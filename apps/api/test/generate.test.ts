import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { fields, games, registrations, teams, tournaments } from '../src/db/schema';
import { eq } from 'drizzle-orm';
import { anon, divisionBody, expectStatus, freshDb, json, makeUser, setupTournament, type Client } from './helpers';

let director: Client;
let admin: Client;
beforeAll(async () => {
  await freshDb();
  admin = await makeUser({ roles: [{ role: 'super_admin' }] });
  director = await makeUser({ roles: [{ role: 'tournament_director' }] });
});

const [SAT, SUN] = ['2030-04-18', '2030-04-19'];

/** A published two-day event (Apr 18-19, two fields) with `n` confirmed teams in one division. */
async function event(n: number) {
  const s = await setupTournament(director, { capacity: Math.max(n, 2) });
  const names = Array.from({ length: n }, (_, i) => `Team ${i + 1}`);
  const rows = n ? await db.insert(teams).values(names.map((name) => ({ name, ageGroup: '10U', ownerUserId: director.userId }))).returning() : [];
  for (const [i, t] of rows.entries()) {
    await db.insert(registrations).values({ referenceCode: `G-${t.id}`, tournamentId: s.t.id, divisionId: s.divisionId, teamId: t.id, status: 'confirmed', createdAt: new Date(2030, 0, 1, 0, i) });
  }
  const base = `/api/admin/tournaments/${s.t.id}`;
  const settings = { format: 'pool_to_single', divisionId: s.divisionId, fieldIds: s.fieldIds, startTimes: { [SAT]: '08:00', [SUN]: '08:00' }, minutesBetweenStarts: 90 };
  const dryRun = (body: Record<string, unknown> = {}, who = admin) => who.post(`${base}/brackets/generate`, { ...settings, ...body, dryRun: true });
  return {
    ...s,
    dryRun,
    /** Preview, then save it, the way the form does. */
    generate: async (body: Record<string, unknown> = {}, who = admin) => {
      const p = await dryRun(body, who);
      return p.statusCode === 200 ? who.post(`${base}/brackets/generate`, { ...settings, ...body, previewToken: json(p).previewToken }) : p;
    },
    save: (body: Record<string, unknown>) => admin.post(`${base}/brackets/generate`, { ...settings, ...body }),
    status: async () => json(expectStatus(await admin.get(`${base}/brackets/generate`), 200)).divisions,
    addDivision: async (name: string, teamsIn: number, sortOrder = 1) => {
      const t2 = json(expectStatus(await director.post(`${base}/divisions`, divisionBody({ name, sortOrder, capacity: 20 })), 201));
      const id: string = t2.divisions.find((d: any) => d.name === name).id;
      const added = await db.insert(teams).values(Array.from({ length: teamsIn }, (_, i) => ({ name: `${name} Team ${i + 1}`, ageGroup: name, ownerUserId: director.userId }))).returning();
      await db.insert(registrations).values(added.map((x, i) => ({ referenceCode: `G-${x.id}`, tournamentId: s.t.id, divisionId: id, teamId: x.id, status: 'confirmed' as const, createdAt: new Date(2030, 0, 1, 0, i) })));
      return id;
    },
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

const mins = (g: any) => Date.parse(g.startsAt) / 60_000;
/** On every field, each game waits out the one before it; no team is in two games at once. */
function expectNoClashes(games: any[]) {
  for (const a of games) {
    for (const b of games) {
      if (a.id === b.id || mins(a) > mins(b) || mins(b) >= mins(a) + a.durationMinutes) continue;
      expect(a.fieldId, `${a.label} and ${b.label} share a field`).not.toBe(b.fieldId);
      expect([a.homeTeamId, a.awayTeamId].some((x) => x && (x === b.homeTeamId || x === b.awayTeamId))).toBe(false);
    }
  }
}

describe('bracket generator', () => {
  it('previews without saving, then saves exactly the preview as a draft', async () => {
    const e = await event(6);
    const plan = json(expectStatus(await e.dryRun(), 200));
    expect(plan).toMatchObject({ pools: [3, 3], poolGames: 6, poolGamesPerTeam: [2, 2], bracketTeams: 6, bracketGames: 7, consolationGames: 2, problem: null, days: [{ date: SAT, games: 6 }, { date: SUN, games: 7 }] });
    expect(await e.games()).toEqual([]);
    expect((await e.status())[0]).toMatchObject({ status: 'none', isPublic: false, settings: null });
    expect((await e.save({})).statusCode).toBe(409); // not previewed

    expect(json(expectStatus(await e.generate(), 200))).toEqual(plan);
    const games = await e.games();
    expect(games.filter((g) => g.stage === 'pool').map((g) => g.date)).toEqual(Array(6).fill(SAT));
    expect(games.filter((g) => g.stage === 'bracket').map((g) => g.date)).toEqual(Array(7).fill(SUN));
    expect(games.some((g) => g.isPublished)).toBe(false);
    const b = await e.bracket();
    expect(b.matchups.flatMap((m: any) => m.slots).every((x: any) => x.team === null)).toBe(true);
    // Seeds 1 and 2 have byes, so their semifinals name the seed, not a game nobody plays.
    expect(b.matchups.filter((m: any) => m.round === 2).map((m: any) => m.game.homePlaceholder)).toEqual(['Seed 1', 'Seed 2']);
    expect(json(await anon.get(`/api/tournaments/${e.t.slug}/brackets`))).toEqual([]);
    expect(await e.preview()).toMatchObject({ canPublish: true, issues: [] });
    expect((await e.status())[0]).toMatchObject({ status: 'draft', isPublic: false, settings: { fieldIds: e.fieldIds, startTimes: { [SAT]: '08:00', [SUN]: '08:00' }, minutesBetweenStarts: 90 } });

    const log = json<any>(await admin.get(`/api/admin/audit-events?tournamentId=${e.t.id}`));
    const entry = (log.items ?? log).find((x: any) => x.action === 'bracket.generate');
    expect(entry.summary).toBe('10U: pool_to_single, 13 games on Field 1, Field 2. Earliest starts: Thursday, April 18 08:00, Friday, April 19 08:00. 90 minutes between starts.');
  });

  it('defaults to pools into a single elimination bracket with no consolation games', async () => {
    const e = await event(8);
    const plan = json(expectStatus(await e.generate({ format: undefined }), 200));
    expect(plan).toMatchObject({ poolGames: 8, poolGamesPerTeam: [2, 2], bracketTeams: 8, bracketGames: 7, consolationGames: 0, days: [{ date: SAT, games: 8 }, { date: SUN, games: 7 }] });
    const b = await e.bracket();
    expect(b.rounds.map((r: any) => r.name)).toEqual(['Quarterfinals', 'Semifinals', 'Championship']);
    expect(b.matchups.flatMap((m: any) => m.slots).every((x: any) => x.team === null)).toBe(true); // seeded after pool play
    expect(json(await director.get(`/api/admin/tournaments/${e.t.id}`)).divisions[0].tiebreakers).toEqual(['runs_allowed', 'runs_scored']);
    expect((await e.status())[0].settings.format).toBe('pool_to_single_no_consolation');
  });

  it('uses only the chosen fields, each day\'s start time and the spacing, with bracket games after their feeders', async () => {
    const e = await event(8);
    const [only] = e.fieldIds;
    expectStatus(await e.generate({ fieldIds: [only], startTimes: { [SAT]: '07:15', [SUN]: '09:00' }, minutesBetweenStarts: 80 }), 200);
    const games = await e.games();
    expect(new Set(games.map((g) => g.fieldId))).toEqual(new Set([only]));
    // One field, no rest rule: every start is exactly 80 minutes after the last.
    const starts = (day: string) => games.filter((g) => g.date === day).map((g) => g.time).sort();
    expect(starts(SAT)).toEqual(['07:15', '08:35', '09:55', '11:15', '12:35', '13:55', '15:15', '16:35']);
    expect(starts(SUN)[0]).toBe('09:00');
    expect(starts(SUN)[1]).toBe('10:20');
    expectNoClashes(games);

    expectStatus(await e.generate({ replace: true }), 200);
    const b = await e.bracket();
    for (const m of b.matchups) {
      const next = b.matchups.find((x: any) => x.id === m.advancesTo?.matchupId);
      if (m.game && next) expect(mins(next.game)).toBeGreaterThanOrEqual(mins(m.game) + 90);
    }
    expectNoClashes(await e.games());
  });

  it('lets divisions with different spacing share a field, and leaves the other division alone', async () => {
    const e = await event(4);
    const [f1, f2] = e.fieldIds as [string, string];
    const second = await e.addDivision('12U', 4);
    expectStatus(await e.generate({ fieldIds: [f1, f2] }), 200);
    const of = async (id: string) => (await e.games()).filter((g) => g.divisionId === id).sort((a, b) => a.id.localeCompare(b.id));
    const before = await of(e.divisionId);

    expectStatus(await e.generate({ divisionId: second, fieldIds: [f2], minutesBetweenStarts: 120 }), 200);
    expect(await of(e.divisionId)).toEqual(before);
    const older = await of(second);
    expect(new Set(older.map((g) => g.fieldId))).toEqual(new Set([f2]));
    expectNoClashes(await e.games());
    expect(await e.preview()).toMatchObject({ canPublish: true, issues: [] });

    // Regenerating either one works around the other.
    expectStatus(await e.generate({ startTimes: { [SAT]: '09:00', [SUN]: '09:00' }, format: 'round_robin', replace: true }), 200);
    expect(await of(second)).toEqual(older);
    expectNoClashes(await e.games());
    expect((await e.status()).map((d: any) => d.status)).toEqual(['draft', 'draft']);
  });

  it('counts games in another tournament at the same park, and a team\'s games in another division', async () => {
    const e = await event(4);
    const other = await setupTournament(director, { capacity: 4 });
    const at = (time: string) => new Date(`${SAT}T${time}:00-04:00`);
    const [team] = await db.select().from(registrations).where(eq(registrations.divisionId, e.divisionId)).orderBy(registrations.createdAt);
    await db.insert(games).values([
      { tournamentId: other.t.id, divisionId: other.divisionId, fieldId: e.fieldIds[0]!, startsAt: at('08:00'), durationMinutes: 120, homePlaceholder: 'A', awayPlaceholder: 'B' },
      { tournamentId: other.t.id, divisionId: other.divisionId, fieldId: other.fieldIds[0]!, startsAt: at('08:00'), durationMinutes: 200, homeTeamId: team!.teamId, awayPlaceholder: 'B' },
    ]);
    expectStatus(await e.generate(), 200);
    const pool = (await e.games()).filter((g) => g.stage === 'pool');
    expect(pool.filter((g) => g.fieldId === e.fieldIds[0]).map((g) => g.time).sort()[0]! >= '10:00').toBe(true);
    expect(pool.filter((g) => [g.homeTeamId, g.awayTeamId].includes(team!.teamId)).map((g) => g.time).sort()[0]! >= '11:20').toBe(true);
  });

  it('takes field turnaround out of the spacing instead of adding it on top', async () => {
    const e = await event(4);
    await db.update(tournaments).set({ fieldBufferMinutes: 15, minTeamRestMinutes: 30 }).where(eq(tournaments.id, e.t.id));
    expectStatus(await e.generate({ fieldIds: [e.fieldIds[0]], minutesBetweenStarts: 105 }), 200);
    const games = await e.games();
    expect(games[0].durationMinutes).toBe(90);
    expect(games.map((g) => g.time).sort().slice(0, 1)).toEqual(['08:00']);
    expect(await e.preview()).toMatchObject({ issues: [] });
    expect((await e.dryRun({ minutesBetweenStarts: 20 })).statusCode).toBe(400);
  });

  it('explains a schedule that does not fit and saves nothing', async () => {
    const e = await event(8);
    expectStatus(await e.generate({ format: 'single_elimination' }), 200);
    const before = await e.games();
    const tight = { lastStart: '09:00', minutesBetweenStarts: 180, replace: true };
    const r = json(expectStatus(await e.dryRun(tight), 200));
    expect(r.problem).toBe("These games don't fit: 6 of 8 pool games on Thursday, April 18; 7 of 9 bracket games on Friday, April 19. Nothing was saved. Add more fields, start earlier, or shorten the time between starts.");
    const saved = await e.generate(tight);
    expect(saved.statusCode).toBe(409);
    expect(saved.body).toContain("don't fit");
    expect(await e.games()).toEqual(before);
    expect((await e.status())[0].settings.minutesBetweenStarts).toBe(90);
  });

  it('saves nothing if another division took a slot after the preview', async () => {
    const e = await event(4);
    const second = await e.addDivision('12U', 4);
    const { previewToken } = json(await e.dryRun());
    expectStatus(await e.generate({ divisionId: second }), 200);
    const r = await e.save({ previewToken });
    expect(r.statusCode).toBe(409);
    expect(r.body).toContain('changed since your preview');
    expect((await e.games()).every((g) => g.divisionId === second)).toBe(true);
  });

  it('keeps the public version until the new one is published, then switches games and bracket together', async () => {
    const e = await event(4);
    const publicView = async () => ({
      games: json(await anon.get(`/api/tournaments/${e.t.slug}/games`)).games,
      brackets: json(await anon.get(`/api/tournaments/${e.t.slug}/brackets`)),
    });
    expectStatus(await e.generate({ format: 'single_elimination' }), 200);
    const first = await e.bracket();
    expectStatus(await admin.post(`/api/admin/brackets/${first.id}/publish`, { version: first.version }), 200);
    await e.publish();
    expect((await e.status())[0]).toMatchObject({ status: 'published', isPublic: true });
    const before = await publicView();
    expect(before.brackets[0].matchups.every((m: any) => m.game)).toBe(true);

    const next = { format: 'double_elimination', startTimes: { [SAT]: '10:00', [SUN]: '10:00' } };
    expect((await e.generate(next)).statusCode).toBe(409); // not confirmed
    expect(json(await e.dryRun(next)).existing).toEqual({ games: 3, brackets: 1, isPublic: true });
    expect(await publicView()).toEqual(before);
    expectStatus(await e.generate({ ...next, replace: true }), 200);
    expectStatus(await e.generate({ ...next, replace: true, minutesBetweenStarts: 100 }), 200); // and again before publishing
    expect(await publicView()).toEqual(before);
    expect((await e.status())[0]).toMatchObject({ status: 'draft', isPublic: true });

    const second = await e.bracket();
    expect(second.format).toBe('double_elimination');
    expect((await admin.post(`/api/admin/brackets/${second.id}/publish`, { version: second.version })).statusCode).toBe(409);
    await e.publish();
    const after = await publicView();
    expect(after.brackets.map((b: any) => b.id)).toEqual([second.id]);
    expect(after.games).toHaveLength(7);
    expect(after.games.every((g: any) => before.games.every((x: any) => x.id !== g.id))).toBe(true);
    expect((await e.status())[0]).toMatchObject({ status: 'published', isPublic: true });
  });

  it('will not regenerate once a game is live or scored', async () => {
    const e = await event(4);
    expectStatus(await e.generate(), 200);
    await e.publish();
    const [g] = (await e.games()).filter((x) => x.stage === 'pool');
    expectStatus(await finish(g.id, 3, 2), 200);
    const before = await e.games();
    const r = await e.generate({ replace: true });
    expect(r.statusCode).toBe(409);
    expect(r.body).toContain('live or have scores');
    expect((await e.save({ replace: true, previewToken: 'x' })).statusCode).toBe(409);
    expect((await e.status())[0].blocked).toMatch(/live or have scores/);
    expect(await e.games()).toEqual(before);
  });

  it('checks teams, settings and permission on the server', async () => {
    const e = await event(2);
    expect((await e.dryRun({ format: 'double_elimination' })).body).toContain('at least 3 confirmed teams');
    const other = await event(2);
    const bad = [{ fieldIds: [] }, { fieldIds: [e.fieldIds[0], other.fieldIds[0]] }, { startTimes: { [SAT]: '08:00' } }, { startTimes: { [SAT]: '08:00', [SUN]: '08:00', '2030-04-20': '08:00' } }, { startTimes: { [SAT]: '08:00', [SUN]: '21:00' } }, { minutesBetweenStarts: 0 }, { divisionId: other.divisionId }];
    for (const b of bad) expect((await e.save(b)).statusCode, JSON.stringify(b)).toBe(400);
    await db.update(fields).set({ isActive: false }).where(eq(fields.id, e.fieldIds[0]!));
    expect((await e.dryRun()).statusCode).toBe(400);
    for (const who of [director, await makeUser()]) expect((await e.dryRun({}, who)).statusCode).toBe(403);
    expect((await director.get(`/api/admin/tournaments/${e.t.id}/brackets/generate`)).statusCode).toBe(403);
  });

  it('lists brackets in division order, even after one is edited', async () => {
    const e = await event(4);
    const second = await e.addDivision('12U', 4);
    for (const divisionId of [second, e.divisionId]) expectStatus(await e.generate({ divisionId, format: 'single_elimination' }), 200);
    const list = async () => json<any[]>(await director.get(`/api/admin/tournaments/${e.t.id}/brackets`));
    const before = await list();
    expect(before.map((b) => b.divisionName)).toEqual(['10U', '12U']);
    expectStatus(await director.post(`/api/admin/brackets/${before[0].id}/publish`, { version: before[0].version }), 200);
    expect((await list()).map((b) => b.id)).toEqual(before.map((b) => b.id));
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
