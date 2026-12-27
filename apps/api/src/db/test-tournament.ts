// One temporary tournament for trying the bracket generator, and a complete way to remove it.
//   npm run test-tournament:create
//   npm run test-tournament:delete     lists what will go, asks, then deletes it all or nothing
// Local development database only. Every record is tracked by the fixed ids below, never by name or date.
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import { config, isProd } from '../config';
import { audit } from '../lib/audit';
import { db, pool, type DbOrTx } from './client';
import { divisions, fields, organizations, registrations, registrationStatusEvents, teamMemberships, teams, tournaments, tournamentVenues, user, venues } from './schema';

const id = (n: number) => `7e570000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const TEST_TOURNAMENT_ID = id(1);
export const TEST_ACCOUNT_ID = id(2);
const SLUG = 'test-bracket-weekend';
const PARK = 'new-market';
const DIVISIONS = [
  { age: '10U', teams: 8, dollars: 200, firstId: 1000 },
  { age: '12U', teams: 6, dollars: 250, firstId: 1200 },
  { age: '14U', teams: 5, dollars: 350, firstId: 1400 },
];
export const TEST_TEAM_IDS = DIVISIONS.flatMap((d) => Array.from({ length: d.teams }, (_, i) => id(d.firstId + i + 1)));

/** Throws unless the address is exactly the local development database. */
export function assertLocalDevDb(databaseUrl: string, prod = isProd) {
  const u = new URL(databaseUrl);
  // `search` must be empty because ?host= in a Postgres address overrides the host.
  if (prod || !['localhost', '127.0.0.1'].includes(u.hostname) || u.port !== '5442' || u.pathname !== '/fivediamonds' || u.search)
    throw new Error('This command only runs on the local development database. Nothing was changed.');
}

export async function createTestTournament(): Promise<'created' | 'exists'> {
  return db.transaction(async (tx) => {
    const [have] = await tx.select({ id: tournaments.id }).from(tournaments).where(eq(tournaments.id, TEST_TOURNAMENT_ID));
    if (have) return 'exists';
    const leftovers = [
      ...(await tx.select({ id: user.id }).from(user).where(eq(user.id, TEST_ACCOUNT_ID))),
      ...(await tx.select({ id: teams.id }).from(teams).where(inArray(teams.id, TEST_TEAM_IDS))),
    ];
    if (leftovers.length) throw new Error('The test teams or test account are still there without their tournament. Run the delete command first. Nothing was added.');
    const [taken] = await tx.select({ title: tournaments.title }).from(tournaments).where(eq(tournaments.slug, SLUG));
    if (taken) throw new Error(`"${taken.title}" already uses the web address ${SLUG}. Nothing was added.`);
    const [park] = await tx.select().from(venues).where(eq(venues.slug, PARK));
    const [org] = await tx.select().from(organizations).limit(1);
    if (!park || !org) throw new Error('New Market Civitan Park was not found. Nothing was added.');
    if ((await tx.$count(fields, eq(fields.venueId, park.id))) < 5) throw new Error(`${park.name} does not have its 5 fields. Nothing was added.`);

    // No password, and no "@" in the address, so sign-in and password reset both refuse it.
    await tx.insert(user).values({ id: TEST_ACCOUNT_ID, name: 'TEST - Bracket Test Account', email: 'test-bracket-account-no-sign-in' });
    await tx.insert(tournaments).values({ id: TEST_TOURNAMENT_ID, organizationId: org.id, slug: SLUG, title: 'TEST - Bracket Test Weekend', startsOn: '2027-01-02', endsOn: '2027-01-03', status: 'registration_closed', isDemo: true, publishedAt: new Date() });
    await tx.insert(tournamentVenues).values({ tournamentId: TEST_TOURNAMENT_ID, venueId: park.id });
    for (const [sortOrder, d] of DIVISIONS.entries()) {
      const divisionId = id(10 + sortOrder);
      await tx.insert(divisions).values({ id: divisionId, tournamentId: TEST_TOURNAMENT_ID, name: d.age, ageLabel: d.age, entryFeeCents: d.dollars * 100, sortOrder });
      for (let n = 1; n <= d.teams; n++) {
        const teamId = id(d.firstId + n);
        const registrationId = id(d.firstId + 5000 + n);
        await tx.insert(teams).values({ id: teamId, ownerUserId: TEST_ACCOUNT_ID, name: `TEST ${d.age} Team ${n}`, ageGroup: d.age, isDemo: true });
        await tx.insert(teamMemberships).values({ teamId, userId: TEST_ACCOUNT_ID, role: 'owner', acceptedAt: new Date() });
        // Inserted directly because the normal sign-up needs open registration and sends an email.
        // Each team is a second apart, so they keep their number order.
        await tx.insert(registrations).values({ id: registrationId, referenceCode: `TEST-${d.age}-${n}`, tournamentId: TEST_TOURNAMENT_ID, divisionId, teamId, status: 'confirmed', createdAt: new Date(Date.now() + n * 1000 - 60_000) });
        await tx.insert(registrationStatusEvents).values({ registrationId, fromStatus: null, toStatus: 'confirmed', reason: 'Test tournament' });
      }
    }
    await audit(tx, null, { action: 'tournament.create', entityType: 'tournament', entityId: TEST_TOURNAMENT_ID, tournamentId: TEST_TOURNAMENT_ID, summary: 'TEST - Bracket Test Weekend' });
    return 'created';
  });
}

const T = sql`${TEST_TOURNAMENT_ID}::uuid`;
const ACCOUNT = sql`${TEST_ACCOUNT_ID}::uuid`;
const TEAMS = sql`(${sql.join(TEST_TEAM_IDS.map((t) => sql`${t}::uuid`), sql`, `)})`;
const inTournament = (table: string) => sql`(select id from ${sql.identifier(table)} where tournament_id = ${T})`;
const [REGS, GAMES, BRACKETS, NOTICES] = ['registrations', 'games', 'brackets', 'announcements'].map(inTournament) as [SQL, SQL, SQL, SQL];
const ATTEMPTS = sql`(select id from payment_attempts where registration_id in ${REGS})`;

// What belongs to the test tournament, children first. The preview and the delete both use this one list.
const PARTS: [label: string, table: string, where: SQL][] = [
  ['payment history', 'payment_events', sql`registration_id in ${REGS} or payment_attempt_id in ${ATTEMPTS}`],
  ['payments', 'payment_attempts', sql`registration_id in ${REGS}`],
  ['roster copies', 'tournament_roster_snapshots', sql`registration_id in ${REGS}`],
  ['registration history', 'registration_status_events', sql`registration_id in ${REGS}`],
  ['emails in the dev mailbox', 'notification_deliveries', sql`user_id = ${ACCOUNT} or (split_part(idempotency_key, ':', 1) = 'registration' and split_part(idempotency_key, ':', 2) in (select id::text from registrations where tournament_id = ${T})) or (split_part(idempotency_key, ':', 1) = 'notice' and split_part(idempotency_key, ':', 2) in (select id::text from announcements where tournament_id = ${T}))`],
  ['update-to-game links', 'announcement_games', sql`announcement_id in ${NOTICES} or game_id in ${GAMES}`],
  ['updates', 'announcements', sql`tournament_id = ${T}`],
  ['scorekeeper assignments', 'game_assignments', sql`game_id in ${GAMES}`],
  ['game and score history', 'game_versions', sql`game_id in ${GAMES}`],
  ['games, with their scores', 'games', sql`tournament_id = ${T}`],
  ['bracket lines', 'bracket_advancement_edges', sql`bracket_id in ${BRACKETS}`],
  ['bracket team spots', 'bracket_slots', sql`matchup_id in (select id from bracket_matchups where bracket_id in ${BRACKETS})`],
  ['bracket matchups', 'bracket_matchups', sql`bracket_id in ${BRACKETS}`],
  ['bracket rounds', 'bracket_rounds', sql`bracket_id in ${BRACKETS}`],
  ['brackets', 'brackets', sql`tournament_id = ${T}`],
  ['published schedules', 'schedule_versions', sql`tournament_id = ${T}`],
  ['registrations', 'registrations', sql`tournament_id = ${T}`],
  ['staff roles for this tournament', 'role_assignments', sql`tournament_id = ${T}`],
  ['divisions, with their saved bracket settings', 'divisions', sql`tournament_id = ${T}`],
  ['park links (the park itself stays)', 'tournament_venues', sql`tournament_id = ${T}`],
  ['tournament', 'tournaments', sql`id = ${T}`],
  ['test team players', 'team_roster_entries', sql`team_id in ${TEAMS}`],
  ['test team managers', 'team_memberships', sql`team_id in ${TEAMS}`],
  ['test teams', 'teams', sql`id in ${TEAMS}`],
  ['test account', 'user', sql`id = ${ACCOUNT}`],
];

// Anything here means a test record is used outside the tournament, or other content points at it.
const USED_ELSEWHERE: [problem: string, query: SQL][] = [
  ['A test team is registered in another tournament', sql`select t.title from registrations r join tournaments t on t.id = r.tournament_id where r.team_id in ${TEAMS} and r.tournament_id <> ${T}`],
  ['A test team is in a game in another tournament', sql`select t.title from games g join tournaments t on t.id = g.tournament_id where (g.home_team_id in ${TEAMS} or g.away_team_id in ${TEAMS}) and g.tournament_id <> ${T}`],
  ['A test team is in a bracket in another tournament', sql`select t.title from bracket_slots s join bracket_matchups m on m.id = s.matchup_id join brackets b on b.id = m.bracket_id join tournaments t on t.id = b.tournament_id where s.team_id in ${TEAMS} and b.tournament_id <> ${T}`],
  ['The test account owns or manages a team that is not a test team', sql`select name as title from teams where id not in ${TEAMS} and (owner_user_id = ${ACCOUNT} or id in (select team_id from team_memberships where user_id = ${ACCOUNT}))`],
  ['The test account has a staff role outside the test tournament', sql`select coalesce(t.title, 'All tournaments') as title from role_assignments r left join tournaments t on t.id = r.tournament_id where r.user_id = ${ACCOUNT} and r.tournament_id is distinct from ${T}`],
  ['The test account is assigned to a game in another tournament', sql`select t.title from game_assignments a join games g on g.id = a.game_id join tournaments t on t.id = g.tournament_id where a.user_id = ${ACCOUNT} and g.tournament_id <> ${T}`],
  ['A news post is linked to the test tournament', sql`select title from news_posts where tournament_id = ${T}`],
];

export type TestRecords = { label: string; count: number }[];

/** Counts everything the delete would remove. Throws if a test record is used somewhere else. */
export async function listTestRecords(d: DbOrTx = db): Promise<TestRecords> {
  for (const [problem, query] of USED_ELSEWHERE) {
    const { rows } = await d.execute<{ title: string }>(query);
    if (rows.length) throw new Error(`${problem}: ${[...new Set(rows.map((r) => r.title))].join(', ')}. Nothing was deleted.`);
  }
  const found: TestRecords = [];
  for (const [label, table, where] of PARTS) {
    const { rows } = await d.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)} where ${where}`);
    if (rows[0]!.n) found.push({ label, count: rows[0]!.n });
  }
  return found;
}

/** Deletes exactly what was confirmed, in one transaction. The audit log keeps its entries. */
export async function deleteTestTournament(confirmed: TestRecords) {
  await db.transaction(async (tx) => {
    await tx.select({ id: tournaments.id }).from(tournaments).where(eq(tournaments.id, TEST_TOURNAMENT_ID)).for('update');
    if (JSON.stringify(await listTestRecords(tx)) !== JSON.stringify(confirmed)) throw new Error('The test tournament changed after the list was shown. Nothing was deleted. Run the command again.');
    for (const [, table, where] of PARTS) await tx.execute(sql`delete from ${sql.identifier(table)} where ${where}`);
  });
}

async function main(command: string | undefined) {
  assertLocalDevDb(config.DATABASE_URL);
  if (command === 'create') {
    console.log((await createTestTournament()) === 'created' ? 'Test tournament created.' : 'The test tournament is already there. Nothing was changed.');
    console.log(`Tournament: ${config.APP_ORIGIN}/tournaments/${SLUG}\nBrackets:   ${config.APP_ORIGIN}/admin/tournaments/${TEST_TOURNAMENT_ID}/brackets`);
  } else if (command === 'delete') {
    const found = await listTestRecords();
    if (!found.length) return console.log('There is no test tournament. Nothing to delete.');
    console.log('This will permanently delete the test tournament and everything in it:\n');
    for (const r of found) console.log(`  ${String(r.count).padStart(4)}  ${r.label}`);
    console.log('\nNothing else is touched, and the audit log is kept.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await Promise.race([rl.question('Type DELETE to continue: '), once(rl, 'close').then(() => '')]);
    rl.close();
    if (answer.trim() !== 'DELETE') return console.log('\nCanceled. Nothing was deleted.');
    await deleteTestTournament(found);
    console.log('Test tournament deleted.');
  } else throw new Error('Use "create" or "delete".');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv[2])
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
