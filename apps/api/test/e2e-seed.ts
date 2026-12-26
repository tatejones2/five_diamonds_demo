// Browser-test data: the seed's accounts and pages plus fictional DEMO tournaments, including the sample
// Game Day event. Wipes its database first, so it refuses any database not named for tests.
import { easternDateKey } from '@fd/shared';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { config } from '../src/config';
import { db, pool } from '../src/db/client';
import { bracketMatchups, brackets, fields, gameAssignments, games, roleAssignments, tournaments, venues } from '../src/db/schema';
import { ctxFor, seedBase } from '../src/db/seed';
import { actOnAnnouncement, createAnnouncement } from '../src/services/announcements';
import { createBracket, publishBracket, scheduleMatchup, setSeeds } from '../src/services/brackets';
import { updateGame } from '../src/services/games';
import { createRegistration } from '../src/services/registrations';
import { previewSchedule, publishSchedule, saveDraftGame } from '../src/services/schedule';
import { createDivision, createTournament, getAdminTournament, transitionTournament } from '../src/services/tournaments';
import { refreshDemoEvent } from './demo-event';

const dayOffset = (n: number) => easternDateKey(new Date(Date.now() + n * 86400_000));

async function ensureTestDatabase() {
  const url = new URL(config.DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^\w+_e2e$/.test(name)) throw new Error(`Refusing to load browser-test data into "${name}": it would erase it. The name must end in _e2e.`);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (!rowCount) await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
}

async function seedE2e() {
  await ensureTestDatabase();
  const { admin, scorekeeper, coach2, adminCtx, teamsBy } = await seedBase();

  // ---- Venues (fictional)
  const [v1] = await db
    .insert(venues)
    .values({ slug: 'demo-riverside-park', name: 'DEMO Riverside Park', addressLine1: '100 Example Way', city: 'Greensboro', state: 'NC', postalCode: '27400', directions: 'DEMO directions — replace with verified directions.', parking: 'DEMO parking notes.', policies: 'DEMO facility policies.', isPublished: true, isDemo: true })
    .returning();
  const [v2] = await db
    .insert(venues)
    .values({ slug: 'demo-oak-hollow-complex', name: 'DEMO Oak Hollow Complex', addressLine1: '200 Sample Road', city: 'High Point', state: 'NC', postalCode: '27260', directions: 'DEMO directions.', parking: 'DEMO parking notes.', isPublished: true, isDemo: true })
    .returning();
  const f = await db
    .insert(fields)
    .values([
      { venueId: v1!.id, name: 'Field 1', hasLights: true },
      { venueId: v1!.id, name: 'Field 2', hasLights: true },
      { venueId: v1!.id, name: 'Field 3' },
      { venueId: v2!.id, name: 'Field A', hasLights: true },
      { venueId: v2!.id, name: 'Field B' },
    ])
    .returning();

  // ---- Tournament A: in progress today (game-day demo)
  const tA = await createTournament(adminCtx, {
    title: 'DEMO Fall Classic',
    slug: 'demo-fall-classic',
    startsOn: dayOffset(7),
    endsOn: dayOffset(8),
    region: 'Triad, NC (DEMO)',
    category: 'Weekend tournament',
    summary: 'Fictional demonstration event. Not a real tournament.',
    description: '**DEMO EVENT.** This tournament, its teams and results are fictional sample data for testing the platform.',
    registrationOpensAt: null,
    registrationClosesAt: null,
    rosterLocksAt: null,
    feeInfo: '$350 per team',
    gameGuarantee: '3 games',
    ageCutoff: 'Age as of April 30',
    refundPolicyUrl: null,
    rulesText: 'DEMO rules placeholder. Owner-approved rules required before real events.',
    operationalContacts: 'DEMO contact — replace with approved event contact.',
    reviewMode: 'auto_confirm',
    waitlistEnabled: true,
    paymentRequired: false,
    publicTeamNames: true,
    fieldBufferMinutes: 15,
    minTeamRestMinutes: 30,
    venueIds: [v1!.id],
  });
  await db.update(tournaments).set({ isDemo: true }).where(eq(tournaments.id, tA.id));
  await createDivision(adminCtx, tA.id, { name: '10U', ageLabel: '10U', classification: null, entryFeeCents: null, capacity: 6, rosterMin: 9, rosterMax: 15, allowDuplicateJersey: false, rulesText: null, gameFormat: '2 pool games, then single elimination', defaultGameMinutes: 90, tiesAllowedInPool: true, tiebreakers: [], runDifferentialCap: null, standingsSignedOff: false, sortOrder: 0 });
  let full = await getAdminTournament(tA.id);
  await transitionTournament(adminCtx, tA.id, full.version, 'published_open', null);
  const div10 = full.divisions[0]!;
  const tenU = ['DEMO Thunder', 'DEMO Lightning', 'DEMO Storm', 'DEMO Cyclones', 'DEMO Comets', 'DEMO Rockets'];
  for (const n of tenU) await createRegistration(ctxFor(teamsBy[n]!.owner), { divisionId: div10.id, teamId: teamsBy[n]!.id, joinWaitlistIfFull: true });
  // Teams can only register before the event starts; now move it to today.
  await db.update(tournaments).set({ startsOn: dayOffset(0), endsOn: dayOffset(1) }).where(eq(tournaments.id, tA.id));
  full = await getAdminTournament(tA.id);
  await transitionTournament(adminCtx, tA.id, full.version, 'registration_closed', null);
  full = await getAdminTournament(tA.id);
  await transitionTournament(adminCtx, tA.id, full.version, 'in_progress', null);

  // Pool play: two pools of three on Fields 1–3, today.
  const T = (n: string) => teamsBy[n]!.id;
  const pool = [
    ['A', 'DEMO Thunder', 'DEMO Lightning', 0, '08:00'], ['B', 'DEMO Storm', 'DEMO Cyclones', 1, '08:00'],
    ['A', 'DEMO Comets', 'DEMO Thunder', 0, '10:00'], ['B', 'DEMO Rockets', 'DEMO Storm', 1, '10:00'],
    ['A', 'DEMO Lightning', 'DEMO Comets', 0, '12:00'], ['B', 'DEMO Cyclones', 'DEMO Rockets', 1, '12:00'],
  ] as const;
  const created: string[] = [];
  for (const [p, h, a, fi, time] of pool) {
    const g = await saveDraftGame(adminCtx, tA.id, { divisionId: div10.id, stage: 'pool', poolLabel: p, label: null, fieldId: f[fi]!.id, date: dayOffset(0), time, durationMinutes: 90, homeTeamId: T(h), awayTeamId: T(a), homePlaceholder: null, awayPlaceholder: null });
    created.push(g.id);
  }
  // Bracket: top 4 → semis + final tomorrow (seeds set manually; standings are unofficial).
  const b = await createBracket(adminCtx, tA.id, { divisionId: div10.id, name: '10U Championship Bracket', format: 'single_elimination', size: 4, entrants: 4 });
  const bv = async () => (await db.select().from(brackets).where(eq(brackets.id, b.id)))[0]!;
  await setSeeds(adminCtx, b.id, { version: (await bv()).version, seeds: [{ seed: 1, teamId: T('DEMO Thunder') }, { seed: 2, teamId: T('DEMO Storm') }, { seed: 3, teamId: T('DEMO Lightning') }, { seed: 4, teamId: T('DEMO Cyclones') }], reason: null });
  const ms = await db.select().from(bracketMatchups).where(eq(bracketMatchups.bracketId, b.id));
  const byKey = (k: string) => ms.find((m) => m.key === k)!.id;
  await scheduleMatchup(adminCtx, b.id, { version: (await bv()).version, matchupId: byKey('R1M1'), fieldId: f[0]!.id, date: dayOffset(1), time: '09:00', durationMinutes: 90 });
  await scheduleMatchup(adminCtx, b.id, { version: (await bv()).version, matchupId: byKey('R1M2'), fieldId: f[1]!.id, date: dayOffset(1), time: '09:00', durationMinutes: 90 });
  await scheduleMatchup(adminCtx, b.id, { version: (await bv()).version, matchupId: byKey('R2M1'), fieldId: f[0]!.id, date: dayOffset(1), time: '12:00', durationMinutes: 120 });
  await publishBracket(adminCtx, b.id, (await bv()).version);

  const preview = await previewSchedule(tA.id);
  await publishSchedule(adminCtx, tA.id, { previewToken: preview.token, note: 'DEMO initial schedule', acknowledgeWarnings: true });

  // Two pool games final (live results).
  for (const [id, hs, as] of [[created[0]!, 7, 4], [created[1]!, 3, 3]] as const) {
    const [g] = await db.select().from(games).where(eq(games.id, id));
    await updateGame(adminCtx, id, { version: g!.version, status: 'final', resultType: 'played', homeScore: hs, awayScore: as, forfeitWinner: null, reason: null });
  }
  // Assign the scorekeeper to the next pool game only.
  await db.insert(roleAssignments).values({ userId: scorekeeper.id, role: 'scorekeeper', tournamentId: tA.id });
  await db.insert(gameAssignments).values({ userId: scorekeeper.id, gameId: created[2]!, assignedBy: admin.id });

  const notice = await createAnnouncement(adminCtx, {
    tournamentId: tA.id, scope: 'tournament', scopeId: tA.id, severity: 'advisory', category: 'weather_delay',
    title: 'DEMO: Lightning watch this afternoon',
    body: 'DEMO NOTICE — fictional. Staff are monitoring weather. If play is suspended, check this page for updated start times.',
    effectiveAt: null, expiresAt: null, affectedGameIds: [], source: 'DEMO', linkUrl: null,
  });
  await actOnAnnouncement(adminCtx, notice.id, { version: notice.version, action: 'publish', message: null });

  // ---- Tournament B: upcoming, registration open
  const tB = await createTournament(adminCtx, {
    title: 'DEMO Spring Opener', slug: 'demo-spring-opener', startsOn: dayOffset(21), endsOn: dayOffset(22), region: 'Triad, NC (DEMO)', category: 'Weekend tournament',
    summary: 'Fictional upcoming event for testing registration.', description: '**DEMO EVENT.** Fictional data.', registrationOpensAt: null, registrationClosesAt: new Date(Date.now() + 14 * 86400_000).toISOString(), rosterLocksAt: new Date(Date.now() + 18 * 86400_000).toISOString(),
    feeInfo: '$400 per team', gameGuarantee: '3 games', ageCutoff: 'Age as of April 30', refundPolicyUrl: null, rulesText: null, operationalContacts: null, reviewMode: 'manual_review', waitlistEnabled: true, paymentRequired: false, publicTeamNames: true, fieldBufferMinutes: 15, minTeamRestMinutes: 30, venueIds: [v1!.id, v2!.id],
  });
  await db.update(tournaments).set({ isDemo: true }).where(eq(tournaments.id, tB.id));
  for (const [name, age, cap] of [['10U', '10U', 8], ['12U', '12U', 2]] as const) {
    await createDivision(adminCtx, tB.id, { name, ageLabel: age, classification: null, entryFeeCents: null, capacity: cap, rosterMin: 9, rosterMax: 15, allowDuplicateJersey: false, rulesText: null, gameFormat: '2 pool games, then single elimination', defaultGameMinutes: 90, tiesAllowedInPool: true, tiebreakers: [], runDifferentialCap: null, standingsSignedOff: false, sortOrder: name === '10U' ? 0 : 1 });
  }
  const fb = await getAdminTournament(tB.id);
  await transitionTournament(adminCtx, tB.id, fb.version, 'published_open', null);
  await createRegistration(ctxFor(coach2), { divisionId: fb.divisions[1]!.id, teamId: T('DEMO Hornets'), joinWaitlistIfFull: false });

  // ---- Tournament C: draft (staff-only)
  await createTournament(adminCtx, {
    title: 'DEMO Winter Showcase (draft)', slug: 'demo-winter-showcase', startsOn: dayOffset(60), endsOn: dayOffset(61), region: null, category: null, summary: 'Draft — not public.', description: null,
    registrationOpensAt: null, registrationClosesAt: null, rosterLocksAt: null, feeInfo: null, gameGuarantee: null, ageCutoff: null, refundPolicyUrl: null, rulesText: null, operationalContacts: null, reviewMode: 'manual_review', waitlistEnabled: false, paymentRequired: false, publicTeamNames: true, fieldBufferMinutes: 0, minTeamRestMinutes: 0, venueIds: [],
  });

  // ---- Sample Game Day event
  await refreshDemoEvent();
}

seedE2e()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
