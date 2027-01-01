import { easternDateKey, type Paginated, type PublicTournamentSummary } from '@fd/shared';

/** True only in the GitHub Pages preview, which has no server: saved files stand in for the API. */
export const STATIC_SITE = import.meta.env.VITE_STATIC_SITE === 'true';

/** /content/news?key=welcome -> <site>/data/content/news/welcome.json */
export function staticFile(path: string) {
  const { pathname, searchParams } = new URL(path, 'http://x');
  const key = searchParams.get('key');
  return `${import.meta.env.BASE_URL}data${pathname}${key ? `/${encodeURIComponent(key)}` : ''}.json`;
}

/** Same filters and order as listPublicTournaments in the API. */
export function filterTournaments(all: PublicTournamentSummary[], qs: URLSearchParams, today = easternDateKey(new Date())): Paginated<PublicTournamentSummary> {
  const when = qs.get('when') ?? 'upcoming';
  const q = qs.get('q')?.toLowerCase();
  const age = qs.get('ageLabel');
  const venue = qs.get('venue');
  const availability = qs.get('availability');
  const items = all.filter(
    (t) =>
      (when === 'all' || (when === 'past' ? t.endsOn < today : t.endsOn >= today)) &&
      (!q || t.title.toLowerCase().includes(q)) &&
      (!age || t.ageLabels.includes(age)) &&
      (!venue || t.venues.some((v) => v.slug === venue)) &&
      (availability !== 'open' || (t.registrationState === 'open' && !t.allDivisionsFull)) &&
      (availability !== 'full' || t.allDivisionsFull),
  );
  if (when === 'past') items.reverse();
  const page = Number(qs.get('page') ?? 1);
  const pageSize = Number(qs.get('pageSize') ?? 20);
  return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: items.length };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers like fetch('/api...') would. shortcut: statuses and Game Day are as of the last deploy, run the deploy again to refresh. */
export async function staticFetch(path: string, init: RequestInit): Promise<Response> {
  if (init.method !== 'GET') return json({ error: { code: 'INTERNAL', message: "This is a preview of the site, so sign-in and forms don't work here yet. Nothing was sent." } }, 503);
  if (path === '/me') return json({ user: null, roles: [], isStaff: false });
  const res = await fetch(staticFile(path), { signal: init.signal });
  if (res.status === 404) return json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404);
  if (path === '/homepage-photos') return new Response((await res.text()).replaceAll('"/api/photos/', `"${import.meta.env.BASE_URL}data/photos/`), { status: res.status });
  if (!res.ok || !path.startsWith('/tournaments?')) return res;
  const { items } = (await res.json()) as Paginated<PublicTournamentSummary>;
  return json(filterTournaments(items, new URL(path, 'http://x').searchParams));
}
