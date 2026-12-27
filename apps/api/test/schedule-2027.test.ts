import { asc, count, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { addSchedule2027, FEES, WEEKENDS } from '../src/db/schedule-2027';
import { divisions, tournaments } from '../src/db/schema';
import { ensureParks } from '../src/db/seed';
import { anon, expectStatus, freshDb, json, makeUser, type Client } from './helpers';

const get = async (path: string) => json<any>(expectStatus(await anon.get(`/api${path}`), 200));
let admin: Client;
beforeAll(async () => {
  await freshDb();
  admin = await makeUser({ roles: [{ role: 'super_admin' }] });
  await ensureParks();
  await addSchedule2027();
});

describe('2027 schedule', () => {
  it('adds 11 Saturday-Sunday events with 9 priced divisions each', async () => {
    const { items } = await get('/tournaments?when=all&pageSize=100');
    expect(items.map((t: any) => [t.slug, t.startsOn, t.endsOn])).toEqual(WEEKENDS.map(([s, e]) => [s, s, e]));
    for (const t of items) {
      expect([new Date(t.startsOn).getUTCDay(), new Date(t.endsOn).getUTCDay()]).toEqual([6, 0]);
      expect(t).toMatchObject({ status: 'coming_soon', registrationState: 'not_yet_open', feeRange: '$100-$400', allDivisionsFull: false, isDemo: false });
      const d = await get(`/tournaments/${t.slug}`);
      expect(d.divisions.map((x: any) => [x.name, x.entryFeeCents / 100])).toEqual(FEES.map((f) => [...f]));
      expect(d.divisions.every((x: any) => x.capacity === null && x.spotsRemaining === null && !x.isFull && !x.waitlistAvailable)).toBe(true);
    }
    for (const [age] of FEES) expect((await get(`/tournaments?ageLabel=${age}`)).total).toBe(11);
  });

  it('lists the soonest event first in Admin, with finished events last', async () => {
    const [org] = await db.select({ id: tournaments.organizationId }).from(tournaments).limit(1);
    const past = await db.insert(tournaments).values(['2020-05-02', '2021-05-01'].map((d) => ({ organizationId: org!.id, slug: d, title: d, startsOn: d, endsOn: d }))).returning();
    const list = json<any[]>(expectStatus(await admin.get('/api/admin/tournaments'), 200));
    expect(list.map((t) => t.slug)).toEqual([...WEEKENDS.map(([s]) => s), '2021-05-01', '2020-05-02']);
    for (const t of past) await db.delete(tournaments).where(eq(tournaments.id, t.id));
  });

  it('can run again without duplicates or undoing Admin changes', async () => {
    const rows = await db.select().from(tournaments).orderBy(asc(tournaments.startsOn));
    await db.update(tournaments).set({ title: 'Real Name', slug: 'real-name', status: 'registration_closed' }).where(eq(tournaments.id, rows[0]!.id));
    await db.update(divisions).set({ entryFeeCents: 12345 }).where(eq(divisions.tournamentId, rows[1]!.id));
    const before = [await db.select().from(tournaments).orderBy(asc(tournaments.id)), await db.select().from(divisions).orderBy(asc(divisions.id))];
    expect(await addSchedule2027()).toEqual({ added: 0, kept: 11 });
    expect([await db.select().from(tournaments).orderBy(asc(tournaments.id)), await db.select().from(divisions).orderBy(asc(divisions.id))]).toEqual(before);
    expect((await db.select({ n: count() }).from(divisions))[0]!.n).toBe(99);
  });

  it('refuses registration until an admin sets every team limit and opens it', async () => {
    const [row] = await db.select().from(tournaments).where(eq(tournaments.slug, '2027-04-10'));
    const url = `/api/admin/tournaments/${row!.id}`;
    let t = json<any>(expectStatus(await admin.get(url), 200));
    const team = json<any>(expectStatus(await admin.post('/api/me/teams', { name: 'Early Bird', ageGroup: '7U' }), 201));
    const register = () => admin.post('/api/registrations', { divisionId: t.divisions[0].id, teamId: team.id, joinWaitlistIfFull: false, acknowledgeRules: true });
    const open = () => admin.post(`${url}/transition`, { version: t.version, to: 'published_open', reason: null });
    expect(json<any>(await register()).error.code).toBe('REGISTRATION_CLOSED');

    const { id: _i, ...first } = t.divisions[0];
    expectStatus(await admin.patch(`/api/admin/divisions/${t.divisions[0].id}`, { version: first.version, data: { ...first, capacity: 1 } }), 200);
    const blocked = json<any>(await open()).error;
    expect(blocked.message).toContain('Missing: 8U, 9U');
    expect(blocked.message).not.toContain('7U');

    await db.update(divisions).set({ capacity: 8 }).where(eq(divisions.tournamentId, row!.id));
    expectStatus(await open(), 200);
    expectStatus(await register(), 201);
    expect(await get('/tournaments/2027-04-10')).toMatchObject({ registrationState: 'open' });
    expect((await get('/tournaments/2027-04-10')).divisions[0]).toMatchObject({ capacity: 8, spotsRemaining: 7, teamsEntered: 1 });

    // While registration is open the limit can't be cleared again.
    t = json<any>(expectStatus(await admin.get(url), 200));
    const { id, ...d } = t.divisions[0];
    const cleared = await admin.patch(`/api/admin/divisions/${id}`, { version: d.version, data: { ...d, capacity: null } });
    expect(json<any>(cleared).error.message).toContain('needs a team limit');
  });
});
