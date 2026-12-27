import { eq, sql } from 'drizzle-orm';
import { beforeAll, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { addSchedule2027 } from '../src/db/schedule-2027';
import { divisions, registrations, teams, tournaments } from '../src/db/schema';
import { ensureParks } from '../src/db/seed';
import { assertLocalDevDb, createTestTournament, deleteTestTournament, listTestRecords, TEST_ACCOUNT_ID, TEST_TEAM_IDS, TEST_TOURNAMENT_ID } from '../src/db/test-tournament';
import { anon, expectStatus, freshDb, json, makeUser, type Client } from './helpers';

/** Every row of every table except the audit log, so "nothing else changed" means exactly that. */
async function snapshot() {
  const { rows } = await db.execute<{ t: string }>(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'audit_events' order by 1`);
  const out: Record<string, unknown> = {};
  for (const { t } of rows) out[t] = (await db.execute(sql`select count(*)::int as n, md5(string_agg(x::text, '|' order by x::text)) as hash from ${sql.identifier(t)} x`)).rows[0];
  return out;
}

const base = `/api/admin/tournaments/${TEST_TOURNAMENT_ID}`;
let admin: Client;
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  await freshDb();
  admin = await makeUser({ roles: [{ role: 'super_admin' }] });
  await ensureParks();
  await addSchedule2027();
  before = await snapshot();
});

it('refuses every database except the local development one', () => {
  const url = (s: string) => () => assertLocalDevDb(`postgres://u:p@${s}`, false);
  expect(url('localhost:5442/fivediamonds')).not.toThrow();
  for (const bad of ['db.example.com:5442/fivediamonds', 'localhost:5432/fivediamonds', 'localhost:5442/fivediamonds_test', 'localhost:5442/fivediamonds?host=db.example.com']) expect(url(bad)).toThrow(/only runs on the local/);
  expect(() => assertLocalDevDb('postgres://u:p@localhost:5442/fivediamonds', true)).toThrow();
});

it('creates one public Demo tournament with approved teams, no games and no emails', async () => {
  expect(await createTestTournament()).toBe('created');
  const once = await snapshot();
  expect(await createTestTournament()).toBe('exists');
  expect(await snapshot()).toEqual(once);
  for (const t of ['games', 'brackets', 'schedule_versions', 'notification_deliveries', 'account', 'team_roster_entries']) expect(once[t]).toEqual(before[t]);
  const t = json<any>(expectStatus(await anon.get('/api/tournaments/test-bracket-weekend'), 200));
  expect(t).toMatchObject({ startsOn: '2027-01-02', endsOn: '2027-01-03', isDemo: true, registrationState: 'closed' });
  expect(t.divisions.map((d: any) => [d.name, d.entryFeeCents])).toEqual([['10U', 20000], ['12U', 25000], ['14U', 35000]]);
  // Nobody can set a password for the test account.
  expect((await anon.post('/api/auth/request-password-reset', { email: 'test-bracket-account-no-sign-in' })).statusCode).toBe(400);
});

it('deletes everything made inside it and leaves every other row as it was', async () => {
  const d = json<any>(expectStatus(await admin.get(base), 200));
  const divisionId = d.divisions[0].id;
  const venue = (await db.query.venues.findFirst({ where: (v, { eq: is }) => is(v.slug, 'new-market') }))!;
  const fieldIds = (await db.query.fields.findMany({ where: (f, { eq: is }) => is(f.venueId, venue.id) })).map((f) => f.id);
  const settings = { format: 'pool_to_single', divisionId, fieldIds, startTimes: { '2027-01-02': '08:00', '2027-01-03': '08:00' }, minutesBetweenStarts: 90 };
  const { previewToken } = json<any>(expectStatus(await admin.post(`${base}/brackets/generate`, { ...settings, dryRun: true }), 200));
  expectStatus(await admin.post(`${base}/brackets/generate`, { ...settings, previewToken }), 200);
  const { token } = json<any>(await admin.post(`${base}/schedule/validate`));
  expectStatus(await admin.post(`${base}/schedule/publish`, { previewToken: token, note: null, acknowledgeWarnings: true }), 200);
  const g = json<any[]>(await admin.get(`${base}/games`)).find((x) => x.homeTeamId && x.awayTeamId);
  expectStatus(await admin.patch(`/api/admin/games/${g.id}`, { version: g.version, status: 'final', resultType: 'played', homeScore: 5, awayScore: 3, forfeitWinner: null }), 200);

  // A test team used by another tournament stops everything.
  const [other] = await db.select({ id: divisions.id, tournamentId: divisions.tournamentId }).from(divisions).innerJoin(tournaments, eq(tournaments.id, divisions.tournamentId)).where(eq(tournaments.slug, '2027-03-06')).limit(1);
  const [extra] = await db.insert(registrations).values({ referenceCode: 'ELSEWHERE', tournamentId: other!.tournamentId, divisionId: other!.id, teamId: TEST_TEAM_IDS[0]!, status: 'withdrawn' }).returning();
  await expect(listTestRecords()).rejects.toThrow(/registered in another tournament: 2027 Tournament Series #1/);
  await expect(deleteTestTournament([])).rejects.toThrow(/another tournament/);
  await db.delete(registrations).where(eq(registrations.id, extra!.id));
  const [team] = await db.insert(teams).values({ ownerUserId: TEST_ACCOUNT_ID, name: 'Not a test team', ageGroup: '10U' }).returning();
  await expect(listTestRecords()).rejects.toThrow(/not a test team/);
  await db.delete(teams).where(eq(teams.id, team!.id));

  const full = await snapshot();
  const found = await listTestRecords();
  expect(found.find((r) => r.label === 'published schedules')?.count).toBe(1);
  await expect(deleteTestTournament(found.slice(1))).rejects.toThrow(/changed after the list/);
  // A failure at the very last step puts everything back.
  await db.execute(sql`create function block_user_delete() returns trigger language plpgsql as $$ begin raise exception 'blocked'; end $$`);
  await db.execute(sql`create trigger block_user_delete before delete on "user" for each row execute function block_user_delete()`);
  await expect(deleteTestTournament(found)).rejects.toThrow();
  await db.execute(sql`drop function block_user_delete cascade`);
  expect(await snapshot()).toEqual(full);

  await deleteTestTournament(found);
  expect(await snapshot()).toEqual(before);
  expect(await listTestRecords()).toEqual([]);
});
