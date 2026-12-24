import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { registrations, teams } from '../src/db/schema';
import { eq } from 'drizzle-orm';
import { anon, divisionBody, expectStatus, freshDb, json, makeUser, setupTournament, type Client } from './helpers';

let director: Client;
beforeAll(async () => {
  await freshDb();
  director = await makeUser({ roles: [{ role: 'tournament_director' }] });
});

/** A published two-day event (Apr 18-19, two fields) with `n` confirmed teams in one division. */
async function event(n: number) {
  const s = await setupTournament(director, { capacity: Math.max(n, 2) });
  const names = Array.from({ length: n }, (_, i) => `Team ${i + 1}`);
  const rows = n ? await db.insert(teams).values(names.map((name) => ({ name, ageGroup: '10U', ownerUserId: director.userId }))).returning() : [];
  for (const [i, t] of rows.entries()) {
    await db.insert(registrations).values({ referenceCode: `G-${t.id}`, tournamentId: s.t.id, divisionId: s.divisionId, teamId: t.id, status: 'confirmed', createdAt: new Date(2030, 0, 1, 0, i) });
  }
  const base = `/api/admin/tournaments/${s.t.id}`;
  return {
    ...s,
    generate: (body: Record<string, unknown> = {}, who = director) => who.post(`${base}/brackets/generate`, { divisionIds: [s.divisionId], ...body }),
    games: async () => json<any[]>(expectStatus(await director.get(`${base}/games`), 200)),
    bracket: async () => json<any[]>(expectStatus(await director.get(`${base}/brackets`), 200))[0],
    preview: async () => json(expectStatus(await director.post(`${base}/schedule/validate`), 200)),
    publish: async () => {
      const { token } = json(await director.post(`${base}/schedule/validate`));
      return expectStatus(await director.post(`${base}/schedule/publish`, { previewToken: token, note: null, acknowledgeWarnings: true }), 200);
    },
  };
}

async function finish(gameId: string, home: number, away: number, extra: Record<string, unknown> = {}) {
  const g = json(await director.get(`/api/admin/games/${gameId}`)).game;
  return director.patch(`/api/admin/games/${gameId}`, { version: g.version, status: 'final', resultType: 'played', homeScore: home, awayScore: away, forfeitWinner: null, ...extra });
}

describe('tournament generator', () => {
  it('defaults to pool play on the first day and a bracket on the last, all as drafts', async () => {
    const e = await event(6);
    const plan = json(expectStatus(await e.generate({ dryRun: true }), 200));
    expect(plan.divisions[0]).toMatchObject({ pools: [3, 3], poolGames: 6, poolGamesPerTeam: [2, 2], bracketTeams: 6, bracketGames: 7, consolationGames: 2, skipped: null, unplaced: 0 });
    expect(await e.games()).toEqual([]); // a dry run writes nothing

    expect(json(expectStatus(await e.generate(), 200))).toEqual(plan);
    const games = await e.games();
    expect(games.filter((g) => g.stage === 'pool').map((g) => g.date)).toEqual(Array(6).fill('2030-04-18'));
    expect(games.filter((g) => g.stage === 'bracket').map((g) => g.date)).toEqual(Array(7).fill('2030-04-19'));
    expect(games.some((g) => g.isPublished)).toBe(false);
    const b = await e.bracket();
    expect(b.matchups.flatMap((m: any) => m.slots).every((x: any) => x.team === null)).toBe(true);
    // Seeds 1 and 2 have byes, so their semifinals name the seed, not a game nobody plays.
    expect(b.matchups.filter((m: any) => m.round === 2).map((m: any) => m.game.homePlaceholder)).toEqual(['Seed 1', 'Seed 2']);
    expect(json(await anon.get(`/api/tournaments/${e.t.slug}/brackets`))).toEqual([]);
    expect(await e.preview()).toMatchObject({ canPublish: true, issues: [] });
  });

  it('replaces drafts only when told to, and never touches published games', async () => {
    const e = await event(4);
    expectStatus(await e.generate(), 200);
    expect((await e.generate({ format: 'round_robin' })).statusCode).toBe(409);
    expectStatus(await e.generate({ format: 'round_robin', replace: true }), 200);
    expect(await e.games()).toHaveLength(6);
    expect(await e.bracket()).toBeUndefined();

    await e.publish();
    const before = await e.games();
    expect(json(await e.generate({ dryRun: true, replace: true })).divisions[0].skipped).toMatch(/published/);
    expect((await e.generate({ replace: true })).statusCode).toBe(409);
    expect(await e.games()).toEqual(before);
  });

  it('lists brackets in division order, even after one is edited', async () => {
    const e = await event(4);
    const url = `/api/admin/tournaments/${e.t.id}`;
    const t2 = json(expectStatus(await director.post(`${url}/divisions`, divisionBody({ name: '12U', sortOrder: 1 })), 201));
    const second = t2.divisions.find((d: any) => d.name === '12U').id;
    const regs = await db.select().from(registrations).where(eq(registrations.divisionId, e.divisionId));
    await db.insert(registrations).values(regs.map((r) => ({ referenceCode: `H-${r.id}`, tournamentId: r.tournamentId, divisionId: second, teamId: r.teamId, status: 'confirmed' as const })));
    expectStatus(await e.generate({ divisionIds: [e.divisionId, second], format: 'single_elimination' }), 200);
    const list = async () => json<any[]>(await director.get(`${url}/brackets`));
    const before = await list();
    expect(before.map((b) => b.divisionName)).toEqual(['10U', '12U']);
    expectStatus(await director.post(`/api/admin/brackets/${before[0].id}/publish`, { version: before[0].version }), 200);
    expect((await list()).map((b) => b.id)).toEqual(before.map((b) => b.id));
  });

  it('reports games that do not fit instead of dropping or stacking them', async () => {
    const e = await event(8);
    const r = json(expectStatus(await e.generate({ firstStart: '09:00', lastStart: '09:00' }), 200));
    expect(r.unplaced).toBeGreaterThan(0);
    const games = await e.games();
    expect(games).toHaveLength(8 + 9);
    expect(games.filter((g) => !g.date)).toHaveLength(r.unplaced);
    expect((await e.preview()).canPublish).toBe(false);
  });

  it('checks team counts, input and permission', async () => {
    const e = await event(2);
    expect(json(await e.generate({ format: 'double_elimination', dryRun: true })).divisions[0].skipped).toMatch(/at least 3/);
    expect((await e.generate({ format: 'double_elimination' })).statusCode).toBe(409);
    expect((await e.generate({ firstStart: '18:00', lastStart: '09:00' })).statusCode).toBe(400);
    expect((await e.generate({}, await makeUser())).statusCode).toBe(403);
    const other = await event(2);
    expect((await e.generate({ divisionIds: [other.divisionId] })).statusCode).toBe(400);
  });
});

it('sends first-round losers to one consolation game and semifinal losers home', async () => {
  const e = await event(8);
  expectStatus(await e.generate(), 200);
  const url = `/api/admin/tournaments/${e.t.id}`;
  expect(json(await director.get(url)).divisions[0].tiebreakers).toEqual(['runs_allowed', 'runs_scored']);
  const start = await e.bracket();
  const seeds = json<any[]>(await director.get(`${url}/registrations?status=confirmed`)).map((r, i) => ({ seed: i + 1, teamId: r.team.id }));
  expectStatus(await director.post(`/api/admin/brackets/${start.id}/seeds`, { version: start.version, seeds }), 200);
  await e.publish();
  const inRound = async (name: string) => {
    const b = await e.bracket();
    return b.matchups.filter((m: any) => m.round === b.rounds.find((r: any) => r.name === name).round);
  };
  expect((await inRound('Consolation'))[0].slots.map((s: any) => s.placeholder)).toEqual(['Loser of R1 Game 1', 'Loser of R1 Game 2']);
  const lost: string[] = [];
  for (const m of await inRound('Quarterfinals')) {
    lost.push(m.slots[1].team.name);
    expectStatus(await finish(m.gameId, 4, 1), 200);
  }
  const names = async () => (await inRound('Consolation')).flatMap((m: any) => m.slots.map((s: any) => s.team?.name));
  expect(await names()).toEqual(lost);
  for (const m of await inRound('Semifinals')) expectStatus(await finish(m.gameId, 4, 1), 200);
  for (const m of await inRound('Consolation')) expectStatus(await finish(m.gameId, 4, 1), 200);
  expect(await names()).toEqual(lost); // nobody else drops in
  expect((await inRound('Championship'))[0].slots.every((s: any) => s.team)).toBe(true);
  expect((await e.games()).filter((g) => g.stage === 'bracket')).toHaveLength(9);
});

describe('double elimination', () => {
  async function started(n: number) {
    const e = await event(n);
    expectStatus(await e.generate({ format: 'double_elimination' }), 200);
    expect((await e.preview()).issues.filter((i: any) => i.severity === 'error')).toEqual([]);
    await e.publish();
    const roundOf = (b: any, name: string) => b.matchups.filter((m: any) => m.round === b.rounds.find((r: any) => r.name === name).round);
    return { ...e, roundOf };
  }
  const names = (m: any) => m.slots.map((x: any) => x.team?.name ?? null);

  /** Play every game; the home (top) team always wins until the championship. */
  async function playToFinal(e: Awaited<ReturnType<typeof started>>) {
    for (const { name } of (await e.bracket()).rounds.slice(0, -2)) {
      for (const m of e.roundOf(await e.bracket(), name)) if (m.gameId && m.game.status !== 'final') expectStatus(await finish(m.gameId, 5, 1), 200);
    }
    const b = await e.bracket();
    return { gf: e.roundOf(b, 'Championship')[0], gf2: e.roundOf(b, 'Championship Game 2 (if needed)')[0] };
  }

  it('drops losers to the losers side and plays a second championship only if needed', async () => {
    const e = await started(4);
    let b = await e.bracket();
    expect(b.rounds.map((r: any) => r.side)).toEqual(['winners', 'winners', 'losers', 'losers', 'final', 'final']);
    const [w1] = e.roundOf(b, 'Winners Round 1');
    const [l1] = e.roundOf(b, 'Losers Round 1');
    expect(l1.slots.map((x: any) => x.placeholder)).toEqual(['Loser of Winners Rd 1 #1', 'Loser of Winners Rd 1 #2']);
    expectStatus(await finish(w1.gameId, 7, 2), 200); // Team 1 beats Team 4
    b = await e.bracket();
    expect(names(e.roundOf(b, 'Winners Final')[0])).toEqual(['Team 1', null]);
    expect(names(e.roundOf(b, 'Losers Round 1')[0])).toEqual(['Team 4', null]);

    // Before anything else is played, fixing the result swaps both teams.
    expectStatus(await finish(w1.gameId, 2, 7, { reason: 'Scores swapped' }), 200);
    expect(names(e.roundOf(await e.bracket(), 'Losers Round 1')[0])).toEqual(['Team 1', null]);
    expectStatus(await finish(w1.gameId, 7, 2, { reason: 'Right the first time' }), 200);

    let { gf, gf2 } = await playToFinal(e);
    expect(names(gf)).not.toContain(null);
    const [undefeated, challenger] = names(gf);

    // The undefeated team wins: no second game, publicly too.
    expectStatus(await finish(gf.gameId, 6, 3), 200);
    gf2 = e.roundOf(await e.bracket(), 'Championship Game 2 (if needed)')[0];
    expect(gf2.game.status).toBe('canceled');
    expect(names(gf2)).toEqual([null, null]);
    const pub = json(await anon.get(`/api/tournaments/${e.t.slug}/games`)).games.find((g: any) => g.id === gf2.gameId);
    expect(pub.status).toBe('canceled');

    // Corrected: the challenger won, so the second game is back on with both teams.
    expectStatus(await finish(gf.gameId, 3, 6, { reason: 'Scorebook error' }), 200);
    gf2 = e.roundOf(await e.bracket(), 'Championship Game 2 (if needed)')[0];
    expect(gf2.game.status).toBe('scheduled');
    expect(names(gf2)).toEqual([undefeated, challenger]);
    expectStatus(await finish(gf2.gameId, 4, 2), 200);
  });

  it('resets every later game on both sides when an early result is corrected', async () => {
    const e = await started(5);
    const { gf } = await playToFinal(e);
    expectStatus(await finish(gf.gameId, 6, 3), 200); // second game called off
    const semi = e.roundOf(await e.bracket(), 'Winners Round 2')[0];
    const [winner, loser] = names(semi);
    expect((await finish(semi.gameId, 1, 5, { reason: 'Wrong winner' })).statusCode).toBe(409);
    expectStatus(await finish(semi.gameId, 1, 5, { reason: 'Wrong winner', downstreamResolution: 'reset_downstream' }), 200);

    const b = await e.bracket();
    expect(names(e.roundOf(b, 'Winners Final')[0])).toContain(loser);
    const losersSide = b.matchups.filter((m: any) => b.rounds.find((r: any) => r.round === m.round).side === 'losers');
    expect(losersSide.flatMap(names)).toContain(winner);
    for (const m of [e.roundOf(b, 'Championship')[0], e.roundOf(b, 'Championship Game 2 (if needed)')[0]]) {
      expect(names(m)).toEqual([null, null]);
      expect(m.game).toMatchObject({ status: 'scheduled', homeScore: null });
    }
  });
});
