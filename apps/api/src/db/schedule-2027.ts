// The client's 2027 schedule: 11 weekends at New Market Civitan Park, 9 divisions each.
//   npm run schedule:2027      local database only; adds what is missing, never changes what exists
// Names are temporary. Everything the client hasn't confirmed is left blank (see ADMIN_GUIDE).
import { and, eq, or } from 'drizzle-orm';
import { config, isProd } from '../config';
import { audit } from '../lib/audit';
import { db, pool } from './client';
import { divisions, organizations, tournaments, tournamentVenues, venues } from './schema';

const PARK = 'new-market';
// [Saturday, Sunday], plain calendar dates, so no time zone or daylight saving can move them.
export const WEEKENDS = [
  ['2027-03-06', '2027-03-07'],
  ['2027-03-13', '2027-03-14'],
  ['2027-03-20', '2027-03-21'],
  ['2027-04-10', '2027-04-11'],
  ['2027-04-24', '2027-04-25'],
  ['2027-05-01', '2027-05-02'],
  ['2027-05-15', '2027-05-16'],
  ['2027-05-22', '2027-05-23'],
  ['2027-06-05', '2027-06-06'],
  ['2027-06-19', '2027-06-20'],
  ['2027-06-26', '2027-06-27'],
] as const;
export const FEES = [['7U', 100], ['8U', 100], ['9U', 200], ['10U', 200], ['11U', 250], ['12U', 250], ['13U', 300], ['14U', 350], ['15U', 400]] as const;

export async function addSchedule2027() {
  const host = new URL(config.DATABASE_URL).hostname;
  if (isProd || !['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new Error('The 2027 schedule script only runs against a local database.');
  return db.transaction(async (tx) => {
    const [park] = await tx.select().from(venues).where(eq(venues.slug, PARK));
    if (!park) throw new Error(`Facility "${PARK}" not found. Nothing was added.`);
    await tx.insert(organizations).values({ name: '5 Diamonds Tournament Baseball', slug: '5-diamonds' }).onConflictDoNothing();
    const [org] = await tx.select().from(organizations).limit(1);
    let added = 0;
    for (const [i, [startsOn, endsOn]] of WEEKENDS.entries()) {
      // Matching the weekend too means changing the web address in Admin doesn't bring back a second copy.
      const [have] = await tx
        .select({ id: tournaments.id })
        .from(tournaments)
        .leftJoin(tournamentVenues, eq(tournamentVenues.tournamentId, tournaments.id))
        .where(or(eq(tournaments.slug, startsOn), and(eq(tournaments.startsOn, startsOn), eq(tournamentVenues.venueId, park.id))))
        .limit(1);
      if (have) continue;
      const title = `2027 Tournament Series #${i + 1}`;
      const [t] = await tx.insert(tournaments).values({ organizationId: org!.id, slug: startsOn, title, startsOn, endsOn, status: 'coming_soon', publishedAt: new Date() }).returning();
      await tx.insert(tournamentVenues).values({ tournamentId: t!.id, venueId: park.id });
      await tx.insert(divisions).values(FEES.map(([age, dollars], sortOrder) => ({ tournamentId: t!.id, name: age, ageLabel: age, entryFeeCents: dollars * 100, sortOrder })));
      await audit(tx, null, { action: 'tournament.create', entityType: 'tournament', entityId: t!.id, tournamentId: t!.id, summary: title });
      added++;
    }
    return { added, kept: WEEKENDS.length - added };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  addSchedule2027()
    .then((r) => console.log(`2027 schedule: ${r.added} added, ${r.kept} already there and left unchanged.`))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
