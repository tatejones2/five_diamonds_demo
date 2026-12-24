// The sample Game Day event: always yesterday, today and tomorrow, with finals, one live game and games
// still to come. Rebuilt from scratch on every run through the real services (generator, scoring,
// standings, seeding, advancement), so its standings and bracket always agree with its scores.
//   npm run demo:refresh      local database only; touches nothing but this event and its two parks
import { computeStandings, DEFAULT_TIEBREAKERS, easternDateKey, easternTimeKey } from '@fd/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { auth } from '../auth';
import { config, isProd } from '../config';
import type { AuthedContext } from '../lib/context';
import { bracketView, listBrackets, publishBracket, scheduleMatchup, setSeeds } from '../services/brackets';
import { updateGame } from '../services/games';
import { generateBrackets } from '../services/generate';
import { createRegistration } from '../services/registrations';
import { previewSchedule, publishSchedule, saveDraftGame, serializeAdminGame } from '../services/schedule';
import { createTeam } from '../services/teams';
import { createDivision, createTournament, getAdminTournament, transitionTournament } from '../services/tournaments';
import { db, pool } from './client';
import { brackets, fields, games, paymentAttempts, registrations, roleAssignments, teams, tournaments, user, venues } from './schema';

export const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'demo-password-2026';
export const DEMO_EVENT_SLUG = 'walker-mill-classic';
const TEAM_OWNER = 'sample-teams@demo.5diamonds.invalid';

const PARKS = [
  { slug: 'new-market', name: 'New Market Civitan Park', addressLine1: '5255 Walker Mill Rd', city: 'Sophia', state: 'NC', postalCode: '27350', fieldNames: ['Field A', 'Field B', 'Field C', 'Field D', 'Field E'] },
  { slug: 'carolyn-allen-park', name: 'Carolyn S. Allen Regional Park and Athletic Complex', addressLine1: '3610 Drawbridge Pkwy', city: 'Greensboro', state: 'NC', postalCode: '27410', fieldNames: ['Field 1', 'Field 2', 'Field 3', 'Field 4'] },
];

// Invented names, strongest first.
const TEAMS: Record<string, string[]> = {
  '10U': ['Cedar Fork Otters', 'Millstone Herons', 'Lantern Creek Badgers', 'Copper Ridge Foxes', 'Thistle Hill Goats', 'Quarry Lake Kingfishers', 'Pinewood Porcupines', 'Fiddlers Gap Possums'],
  '12U': ['Saddle Creek Bison', 'Tin Roof Roosters', 'Marble Falls Moose', 'Windy Gap Wrens', 'Juniper Bend Jackrabbits', 'Old Orchard Owls', 'Pebble Brook Beavers', 'Rusty Gate Raccoons'],
};
const SCORES = [[7, 4], [9, 2], [5, 3], [6, 5], [8, 1], [4, 3], [11, 6], [3, 2]] as const;

export async function makeUser(email: string, name: string) {
  await auth.api.signUpEmail({ body: { email, password: DEMO_PASSWORD, name } });
  await db.update(user).set({ emailVerified: true }).where(eq(user.email, email));
  const [u] = await db.select().from(user).where(eq(user.email, email));
  return u!;
}

export const ctxFor = (u: typeof user.$inferSelect, roles: AuthedContext['roles'] = []): AuthedContext => ({
  user: { id: u.id, name: u.name, email: u.email, emailVerified: true, twoFactorEnabled: false },
  roles,
  ip: 'seed',
});

/** The real ballparks, added only when missing. Details that staff have edited are left alone. */
async function ensureParks() {
  for (const { fieldNames, ...park } of PARKS) {
    const [added] = await db.insert(venues).values({ ...park, isPublished: true }).onConflictDoNothing().returning();
    if (added) await db.insert(fields).values(fieldNames.map((name) => ({ venueId: added.id, name })));
  }
}

async function removeOldEvent() {
  await db.transaction(async (tx) => {
    const [old] = await tx.select().from(tournaments).where(eq(tournaments.slug, DEMO_EVENT_SLUG)).for('update');
    if (!old) return;
    if (!old.isDemo) throw new Error(`"${old.title}" uses the sample event's address but is not marked Demo. Nothing was changed.`);
    const regIds = (await tx.select({ id: registrations.id }).from(registrations).where(eq(registrations.tournamentId, old.id))).map((r) => r.id);
    await tx.delete(games).where(eq(games.tournamentId, old.id));
    await tx.delete(brackets).where(eq(brackets.tournamentId, old.id));
    if (regIds.length) await tx.delete(paymentAttempts).where(inArray(paymentAttempts.registrationId, regIds));
    await tx.delete(registrations).where(eq(registrations.tournamentId, old.id));
    await tx.delete(tournaments).where(eq(tournaments.id, old.id));
  });
}

const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export async function refreshDemoEvent(now = new Date()) {
  const host = new URL(config.DATABASE_URL).hostname;
  if (isProd || !['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new Error('The sample event can only be loaded into a local database.');
  const [admin] = await db.select({ u: user }).from(user).innerJoin(roleAssignments, eq(roleAssignments.userId, user.id)).where(and(eq(roleAssignments.role, 'super_admin'), eq(user.email, 'admin@demo.5diamonds.invalid')));
  if (!admin) throw new Error('Demo accounts not found. Run "npm start" once to load the demo data first.');
  const adminCtx = ctxFor(admin.u, [{ role: 'super_admin', tournamentId: null }]);

  const today = easternDateKey(now);
  const [yesterday, tomorrow] = [addDays(today, -1), addDays(today, 1)];
  // The live game started about 40 minutes ago, kept inside a normal playing day (9 AM to 7 PM starts).
  const [h, m] = easternTimeKey(now).split(':').map(Number) as [number, number];
  const live = Math.min(19 * 60, Math.max(9 * 60, Math.floor((h * 60 + m - 40) / 15) * 15));
  const [earlier, liveAt, later] = [clock(live - 105), clock(live), clock(live + 105)];

  await ensureParks();
  await removeOldEvent();

  const [park] = await db.select().from(venues).where(eq(venues.slug, PARKS[0]!.slug));
  const f = await db.select().from(fields).where(and(eq(fields.venueId, park!.id), eq(fields.isActive, true))).orderBy(asc(fields.name));
  if (f.length < 4) throw new Error(`${park!.name} needs at least 4 active fields.`);

  // Registration only works before an event starts, so teams enter while it is dated next month.
  const t = await createTournament(adminCtx, {
    title: 'Walker Mill Classic', slug: DEMO_EVENT_SLUG, startsOn: addDays(today, 30), endsOn: addDays(today, 32), region: 'Triad, NC', category: 'Weekend tournament',
    summary: 'Sample event for the demo site. Not a real tournament.', description: 'Sample event for the demo site. Not a real tournament. Teams, games and scores are made up.',
    registrationOpensAt: null, registrationClosesAt: null, rosterLocksAt: null, feeInfo: '$450 per team', gameGuarantee: '4 games', ageCutoff: 'Age as of April 30', refundPolicyUrl: null, rulesText: null, operationalContacts: null,
    reviewMode: 'auto_confirm', waitlistEnabled: true, paymentRequired: false, publicTeamNames: true, fieldBufferMinutes: 15, minTeamRestMinutes: 30, venueIds: [park!.id],
  });
  await db.update(tournaments).set({ isDemo: true }).where(eq(tournaments.id, t.id));
  for (const [i, age] of Object.keys(TEAMS).entries()) {
    await createDivision(adminCtx, t.id, { name: age, ageLabel: age, classification: null, capacity: 8, rosterMin: null, rosterMax: 15, allowDuplicateJersey: false, rulesText: null, gameFormat: '2 pool games, then single elimination with a consolation game', defaultGameMinutes: 90, tiesAllowedInPool: true, tiebreakers: DEFAULT_TIEBREAKERS, runDifferentialCap: null, standingsSignedOff: true, sortOrder: i });
  }
  const { version, divisions: divs } = await getAdminTournament(t.id);
  await transitionTournament(adminCtx, t.id, version, 'published_open', null);

  const [found] = await db.select().from(user).where(eq(user.email, TEAM_OWNER));
  const owner = ctxFor(found ?? (await makeUser(TEAM_OWNER, 'Sample Teams')));
  const strength = new Map<string, number>();
  for (const d of divs) {
    for (const [i, name] of TEAMS[d.name]!.entries()) {
      const [have] = await db.select({ id: teams.id }).from(teams).where(and(eq(teams.ownerUserId, owner.user.id), eq(teams.name, name)));
      const team = have ?? (await createTeam(owner, { name, ageGroup: d.name, organizationName: null, city: null, state: null, coachContactName: null, coachContactPhone: null, coachContactEmail: null }));
      strength.set(team.id, i);
      await createRegistration(owner, { divisionId: d.id, teamId: team.id, joinWaitlistIfFull: false });
    }
  }
  await db.update(tournaments).set({ startsOn: yesterday, endsOn: tomorrow }).where(eq(tournaments.id, t.id));
  await transitionTournament(adminCtx, t.id, version + 1, 'in_progress', null);

  // ---- Schedule: the generator places pool play yesterday and the bracket tomorrow; then the 10U first
  // round and the second half of 12U pool play move to today, around the live game.
  await generateBrackets(adminCtx, t.id, { format: 'pool_to_single', divisionIds: divs.map((d) => d.id), poolGames: 2, advance: null, firstStart: '08:00', lastStart: '20:00', replace: false, dryRun: false });
  const [d10, d12] = divs as [(typeof divs)[0], (typeof divs)[0]];
  const loadGames = () => db.select().from(games).where(eq(games.tournamentId, t.id)).orderBy(asc(games.startsAt), asc(games.id));
  const poolOf = async (divisionId: string) => (await loadGames()).filter((g) => g.divisionId === divisionId && g.stage === 'pool');
  const b10 = async () => (await listBrackets(t.id, { publishedOnly: false })).find((b) => b.divisionId === d10.id)!;

  const second = (await poolOf(d12.id)).slice(4);
  for (const [i, g] of second.entries()) {
    const { id, version: v, divisionId, stage, poolLabel, label, homeTeamId, awayTeamId, homePlaceholder, awayPlaceholder, durationMinutes } = serializeAdminGame(g);
    await saveDraftGame(adminCtx, t.id, { id, version: v, divisionId, stage, poolLabel, label, homeTeamId, awayTeamId, homePlaceholder, awayPlaceholder, durationMinutes, fieldId: f[i < 1 ? 3 : i]!.id, date: today, time: i < 1 ? earlier : later });
  }
  const view = await bracketView(await b10(), () => null, { publicTeamNames: true });
  const quarters = view.matchups.filter((x) => x.round === 1).sort((a, b) => a.position - b.position);
  const consolation = view.matchups.filter((x) => view.rounds.find((r) => r.round === x.round)?.side === 'consolation').sort((a, b) => a.position - b.position)[0]!;
  for (const [matchupId, field, time] of [[quarters[0]!.id, 0, earlier], [quarters[1]!.id, 1, earlier], [quarters[2]!.id, 2, earlier], [quarters[3]!.id, 0, liveAt], [consolation.id, 0, later]] as const) {
    const b = await b10();
    await scheduleMatchup(adminCtx, b.id, { version: b.version, matchupId, fieldId: f[field]!.id, date: today, time, durationMinutes: 90 });
  }
  const preview = await previewSchedule(t.id);
  if (!preview.canPublish) throw new Error(`Sample schedule has errors: ${preview.issues.map((i) => i.message).join(' ')}`);
  await publishSchedule(adminCtx, t.id, { previewToken: preview.token, note: null, acknowledgeWarnings: true });

  // ---- Results, entered the way staff would. The favorite wins except where `upset` says otherwise.
  const score = async (gameId: string, i: number, upset = false) => {
    const [g] = await db.select().from(games).where(eq(games.id, gameId));
    const homeWins = strength.get(g!.homeTeamId!)! < strength.get(g!.awayTeamId!)! !== upset;
    const [w, l] = SCORES[i % SCORES.length]!;
    await updateGame(adminCtx, gameId, { version: g!.version, status: 'final', resultType: 'played', homeScore: homeWins ? w : l, awayScore: homeWins ? l : w, forfeitWinner: null, reason: null });
  };
  for (const [i, g] of (await poolOf(d10.id)).entries()) await score(g.id, i, i === 5);
  for (const [i, g] of (await poolOf(d12.id)).filter((x) => x.id !== second[1]!.id && x.id !== second[2]!.id && x.id !== second[3]!.id).entries()) await score(g.id, i + 3);

  const finals = (await poolOf(d10.id)).map((g) => ({ ...g, homeTeamId: g.homeTeamId!, awayTeamId: g.awayTeamId! }));
  const { rows } = computeStandings(TEAMS['10U']!.map((name, i) => ({ id: [...strength.keys()][i]!, name })), finals, { tiebreakers: DEFAULT_TIEBREAKERS, runDifferentialCap: null, signedOff: true });
  const b = await b10();
  await setSeeds(adminCtx, b.id, { version: b.version, seeds: rows.map((r, i) => ({ seed: i + 1, teamId: r.teamId })), reason: null });
  await publishBracket(adminCtx, b.id, (await b10()).version);

  const gameFor = async (matchupId: string) => (await db.select().from(games).where(eq(games.bracketMatchupId, matchupId)))[0]!;
  for (const [i, q] of quarters.slice(0, 3).entries()) await score((await gameFor(q.id)).id, i, i === 1);
  const g = await gameFor(quarters[3]!.id);
  await updateGame(adminCtx, g.id, { version: g.version, status: 'in_progress', resultType: 'played', homeScore: 4, awayScore: 3, forfeitWinner: null, reason: null });
  return { title: t.title, slug: DEMO_EVENT_SLUG, dates: `${yesterday} to ${tomorrow}`, liveAt, liveField: f[0]!.name };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  refreshDemoEvent()
    .then((r) => console.log(`\n${r.title} refreshed: ${r.dates}. Live game: today ${r.liveAt} (24-hour Eastern) on ${r.liveField}.\nOpen /game-day or /tournaments/${r.slug}`))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
