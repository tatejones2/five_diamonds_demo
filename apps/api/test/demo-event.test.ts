import { easternDateKey } from '@fd/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { DEMO_EVENT_SLUG, refreshDemoEvent } from './demo-event';
import { roleAssignments, tournaments } from '../src/db/schema';
import { makeUser as seedUser } from '../src/db/seed';
import { anon, divisionBody, expectStatus, freshDb, json, makeUser, tournamentBody, type Client } from './helpers';

const get = async (path: string) => json<any>(expectStatus(await anon.get(`/api${path}`), 200));
const today = easternDateKey(new Date());
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);

let director: Client;
beforeAll(async () => {
  await freshDb();
  director = await makeUser({ roles: [{ role: 'super_admin' }] });
});

describe('sample Game Day event', () => {
  beforeAll(async () => {
    const admin = await seedUser('admin@demo.5diamonds.invalid', 'DEMO Super Admin');
    await db.insert(roleAssignments).values({ userId: admin.id, role: 'super_admin', tournamentId: null });
    await refreshDemoEvent();
    await refreshDemoEvent();
  });

  it('is replaced, not duplicated, and is on Game Day today', async () => {
    const list = await get('/game-day');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ slug: DEMO_EVENT_SLUG, isToday: true, status: 'in_progress', registrationState: 'closed', isDemo: true });
    expect((await get(`/tournaments/${DEMO_EVENT_SLUG}/teams`)).divisions.map((d: any) => d.confirmedCount)).toEqual([8, 8]);
  });

  it('has finals, exactly one live game today, and games still to come on several fields', async () => {
    const { games } = await get(`/tournaments/${DEMO_EVENT_SLUG}/games`);
    const by = (s: string) => games.filter((g: any) => g.status === s);
    expect(by('in_progress').map((g: any) => easternDateKey(g.startsAt))).toEqual([today]);
    expect(by('final').length).toBeGreaterThanOrEqual(15);
    expect(by('scheduled').some((g: any) => easternDateKey(g.startsAt) === today)).toBe(true);
    expect(by('final').every((g: any) => g.startsAt < by('in_progress')[0].startsAt)).toBe(true);
    expect(by('scheduled').every((g: any) => g.startsAt > by('in_progress')[0].startsAt)).toBe(true);
    expect(new Set(games.map((g: any) => g.field.name)).size).toBeGreaterThanOrEqual(4);
  });

  it('has standings, seeds and a bracket that match its scores', async () => {
    const { games } = await get(`/tournaments/${DEMO_EVENT_SLUG}/games`);
    const standings = await get(`/tournaments/${DEMO_EVENT_SLUG}/standings`);
    const all: any[] = [];
    for (const d of standings) {
      for (const p of d.pools) {
        for (const r of p.rows) {
          const mine = games.filter((g: any) => g.stage === 'pool' && g.status === 'final' && [g.home.id, g.away.id].includes(r.team.id));
          const wins = mine.filter((g: any) => (g.home.id === r.team.id) === (g.winner === 'home')).length;
          const scored = mine.reduce((n: number, g: any) => n + (g.home.id === r.team.id ? g.homeScore : g.awayScore), 0);
          expect([r.gamesPlayed, r.wins, r.runsScored]).toEqual([mine.length, wins, scored]);
          expect(r.unresolvedTie).toBe(false);
          if (d.divisionName === '10U') all.push(r);
        }
      }
    }
    const [bracket] = await get(`/tournaments/${DEMO_EVENT_SLUG}/brackets`);
    const bySeed = all.sort((a, b) => b.wins - a.wins || a.runsAllowed - b.runsAllowed || b.runsScored - a.runsScored).map((r) => r.team.id);
    const first = bracket.matchups.filter((m: any) => m.round === 1);
    for (const s of first.flatMap((m: any) => m.slots)) expect(s.team.id).toBe(bySeed[s.seed - 1]);
    const done = bracket.matchups.filter((m: any) => m.game?.status === 'final');
    expect(done).toHaveLength(3);
    for (const m of done) {
      const winner = m.slots[m.winnerSlot === 'top' ? 0 : 1].team.id;
      expect(winner).toBe(m.game[m.game.winner].id);
      const next = bracket.matchups.find((x: any) => x.id === m.advancesTo.matchupId);
      expect(next.slots.map((s: any) => s.team?.id)).toContain(winner);
    }
  });

  it('works at any hour and refuses to replace an event that is not marked Demo', async () => {
    for (const hour of ['06:00', '23:30']) await refreshDemoEvent(new Date(`${today}T${hour}:00-05:00`));
    await db.update(tournaments).set({ isDemo: false }).where(eq(tournaments.slug, DEMO_EVENT_SLUG));
    await expect(refreshDemoEvent()).rejects.toThrow(/not marked Demo/);
    await db.update(tournaments).set({ isDemo: true }).where(eq(tournaments.slug, DEMO_EVENT_SLUG));
  });
});

describe('status and visibility on public and admin pages', () => {
  const make = async (over: Record<string, unknown>, publish = true) => {
    let t = json(expectStatus(await director.post('/api/admin/tournaments', tournamentBody(over)), 201));
    t = json(expectStatus(await director.post(`/api/admin/tournaments/${t.id}/divisions`, divisionBody()), 201));
    return publish ? move(t, 'published_open') : t;
  };
  const move = async (t: any, to: string) => json(expectStatus(await director.post(`/api/admin/tournaments/${t.id}/transition`, { version: t.version, to, reason: 'test' }), 200));
  const publicStatus = async (t: any) => (await anon.get(`/api/tournaments/${t.slug}`)).statusCode;

  it('shows a finished event as completed everywhere and refuses registrations', async () => {
    const t = await make({ startsOn: day(-9), endsOn: day(-8) });
    expect(await get(`/tournaments/${t.slug}`)).toMatchObject({ status: 'completed', registrationState: 'closed' });
    expect(t).toMatchObject({ status: 'published_open', currentStatus: 'completed', registrationState: 'closed' });
    const overview = json(await director.get('/api/admin/overview'));
    const live = overview.tournaments.filter((x: any) => x.currentStatus === 'in_progress').length;
    expect(live).toBe((await get('/game-day')).filter((x: any) => x.isToday).length);
    const team = json(await director.post('/api/me/teams', { name: 'Late Team', ageGroup: '10U' }));
    const r = await director.post('/api/registrations', { divisionId: t.divisions[0].id, teamId: team.id, joinWaitlistIfFull: false, acknowledgeRules: true });
    expect(json(r).error.code).toBe('REGISTRATION_CLOSED');
  });

  it('shows the game guarantee and age cutoff, and nothing when they are blank', async () => {
    const t = await make({ gameGuarantee: '3 games', ageCutoff: 'Age as of April 30' });
    expect(await get(`/tournaments/${t.slug}`)).toMatchObject({ gameGuarantee: '3 games', ageCutoff: 'Age as of April 30' });
    expect(await get(`/tournaments/${(await make({ gameGuarantee: ' ' })).slug}`)).toMatchObject({ gameGuarantee: null, ageCutoff: null });
  });

  it('hides drafts, including ones that are canceled, but keeps a canceled published event reachable', async () => {
    const draft = await make({}, false);
    expect(await publicStatus(draft)).toBe(404);
    expect(await publicStatus(await move(draft, 'canceled'))).toBe(404);

    const unpublished = await move(await make({}), 'draft');
    expect(await publicStatus(unpublished)).toBe(404);
    expect(await publicStatus(await move(unpublished, 'canceled'))).toBe(404);

    const canceled = await move(await make({ title: 'Rained Out' }), 'canceled');
    expect(await get(`/tournaments/${canceled.slug}`)).toMatchObject({ status: 'canceled', registrationState: 'closed' });
    const slugs = (await get('/tournaments?when=all&pageSize=100')).items.map((x: any) => x.slug);
    expect(slugs).toContain(canceled.slug);
    expect(slugs).not.toContain(draft.slug);
    expect(slugs).not.toContain(unpublished.slug);
    expect((await anon.get('/sitemap.xml')).body).not.toContain(draft.slug);
  });

  it('does not leak a draft event through its notices', async () => {
    const draft = await make({}, false);
    const n = json(expectStatus(await director.post('/api/admin/announcements', { tournamentId: draft.id, scope: 'tournament', scopeId: null, severity: 'info', category: 'general', title: 'Secret notice', body: 'x' }), 201));
    expectStatus(await director.post(`/api/admin/announcements/${n.id}/action`, { version: n.version, action: 'publish' }), 200);
    expect((await get('/alerts')).map((a: any) => a.title)).not.toContain('Secret notice');
  });
});
