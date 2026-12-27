// Local starting data: sample accounts and teams, the two real ballparks, placeholder pages and the 2027
// schedule. It creates no demo tournaments; those live in test/e2e-seed.ts for the browser tests.
// Emails use the reserved .invalid TLD so nothing can ever be delivered to a real person.
import { eq } from 'drizzle-orm';
import { auth } from '../auth';
import { isProd } from '../config';
import type { AuthedContext } from '../lib/context';
import { publishPage, saveNews, savePage, setNewsPublished, upsertFaq } from '../services/content';
import { createTeam, replaceRoster } from '../services/teams';
import { db, pool } from './client';
import { resetDatabase } from './reset';
import { addSchedule2027 } from './schedule-2027';
import { fields, roleAssignments, user, venues } from './schema';

export const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'demo-password-2026';

const PARKS = [
  { slug: 'new-market', name: 'New Market Civitan Park', addressLine1: '5255 Walker Mill Rd', city: 'Sophia', state: 'NC', postalCode: '27350', fieldNames: ['Field 1', 'Field 2', 'Field 3', 'Field 4', 'Field 5'] },
  { slug: 'carolyn-allen-park', name: 'Carolyn S. Allen Regional Park and Athletic Complex', addressLine1: '3610 Drawbridge Pkwy', city: 'Greensboro', state: 'NC', postalCode: '27410', fieldNames: ['Field 1', 'Field 2', 'Field 3', 'Field 4'] },
];


const PLAYER_NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet', 'Kilo', 'Lima'];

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
export async function ensureParks() {
  for (const { fieldNames, ...park } of PARKS) {
    const [added] = await db.insert(venues).values({ ...park, isPublished: true }).onConflictDoNothing().returning();
    if (added) await db.insert(fields).values(fieldNames.map((name) => ({ venueId: added.id, name })));
  }
}

/** Wipes the database and loads everything except tournaments. */
export async function seedBase() {
  if (isProd) throw new Error('Refusing to seed production.');
  await resetDatabase();

  // ---- People (DEMO)
  const admin = await makeUser('admin@demo.5diamonds.invalid', 'DEMO Super Admin');
  const director = await makeUser('director@demo.5diamonds.invalid', 'DEMO Tournament Director');
  const scorekeeper = await makeUser('scorekeeper@demo.5diamonds.invalid', 'DEMO Scorekeeper');
  const editor = await makeUser('editor@demo.5diamonds.invalid', 'DEMO Content Editor');
  const coach1 = await makeUser('coach1@demo.5diamonds.invalid', 'DEMO Coach One');
  const coach2 = await makeUser('coach2@demo.5diamonds.invalid', 'DEMO Coach Two');
  const coach3 = await makeUser('coach3@demo.5diamonds.invalid', 'DEMO Coach Three');
  await db.insert(roleAssignments).values([
    { userId: admin.id, role: 'super_admin', tournamentId: null },
    { userId: director.id, role: 'tournament_director', tournamentId: null },
    { userId: editor.id, role: 'content_editor', tournamentId: null },
  ]);
  const adminCtx = ctxFor(admin, [{ role: 'super_admin', tournamentId: null }]);

  await ensureParks();

  // ---- Teams (DEMO) with synthetic rosters
  const teamSpecs = [
    ['DEMO Thunder', '10U', coach1], ['DEMO Lightning', '10U', coach1], ['DEMO Storm', '10U', coach2], ['DEMO Cyclones', '10U', coach2],
    ['DEMO Comets', '10U', coach3], ['DEMO Rockets', '10U', coach3],
    ['DEMO Bulldogs', '12U', coach1], ['DEMO Hornets', '12U', coach2], ['DEMO Mustangs', '12U', coach3], ['DEMO Falcons', '12U', coach3],
  ] as const;
  const teamsBy: Record<string, { id: string; owner: typeof coach1 }> = {};
  for (const [name, age, owner] of teamSpecs) {
    const t = await createTeam(ctxFor(owner), { name, ageGroup: age, organizationName: 'DEMO Baseball Club', city: 'Greensboro', state: 'NC', coachContactName: owner.name, coachContactPhone: null, coachContactEmail: owner.email });
    const initials = name.replace('DEMO ', '').slice(0, 3);
    await replaceRoster(
      ctxFor(owner),
      t.id,
      0,
      PLAYER_NAMES.slice(0, 11).map((p, i) => ({ playerName: `${p} ${initials}demo`, jerseyNumber: String(i === 0 ? '00' : i * 3) })),
      { staff: false, reason: null },
    );
    teamsBy[name] = { id: t.id, owner };
  }

  // ---- Content (DEMO copy, clearly marked)
  const editorCtx = ctxFor(editor, [{ role: 'content_editor', tournamentId: null }]);
  const pages: [string, string, string][] = [
    ['home_intro', 'Tournament baseball in the Triad', '[DEMO COPY — replace with owner-approved introduction.] Weekend youth baseball tournaments across the North Carolina Triad.'],
    ['about', 'About 5 Diamonds', '[DEMO COPY — owner-approved history required.]\n\nThe legacy site did not include a published history, so this page awaits approved copy.'],
    ['rules', 'Rules', '[DEMO COPY — owner-approved rules required.]\n\nEvent-specific rules appear on each tournament page.'],
    ['get_involved', 'Get Involved', '[DEMO COPY] Interested in bringing your team or helping run events? Contact us.'],
  ];
  for (const [key, title, body] of pages) {
    await savePage(editorCtx, key, { version: 0, title, body, seoDescription: null });
    await publishPage(editorCtx, key, { version: 1 });
  }
  const faqSeed: [string, string][] = [
    ['How do I register a team?', 'Create a free team manager account, add your team, then choose a division on the tournament page. [DEMO FAQ]'],
    ['Are player rosters public?', 'No. Rosters are visible only to the team manager and authorized tournament staff.'],
    ['Where do I find game times on game day?', 'Use Game Day in the top menu, or open the tournament and choose Schedule. Times are Eastern.'],
  ];
  for (const [i, [q, a]] of faqSeed.entries()) {
    await upsertFaq(editorCtx, null, { question: q, answer: a, isPublished: true, sortOrder: i });
  }
  const n = await saveNews(editorCtx, null, null, { title: 'DEMO: Welcome to the new site', slug: 'demo-welcome', excerpt: 'Sample news post for testing.', body: '[DEMO POST] This is placeholder news content.', tournamentId: null });
  await setNewsPublished(editorCtx, n.id, n.version, true);

  return { admin, scorekeeper, coach2, adminCtx, teamsBy };
}

export async function seed() {
  await seedBase();
  await addSchedule2027();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed()
    .then(() => {
      console.log('\nLocal data loaded, with the 2027 schedule. Sample accounts (password: %s):', DEMO_PASSWORD);
      for (const r of ['admin', 'director', 'scorekeeper', 'editor', 'coach1', 'coach2', 'coach3']) console.log(`  ${r}@demo.5diamonds.invalid`);
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
