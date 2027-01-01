import type { PublicTournamentSummary } from '@fd/shared';
import { expect, it } from 'vitest';
import { filterTournaments, staticFetch, staticFile } from './static-api';

const t = (slug: string, over: Partial<PublicTournamentSummary> = {}) =>
  ({ slug, title: `Series ${slug}`, startsOn: slug, endsOn: slug, ageLabels: ['9U'], venues: [{ slug: 'new-market' }], registrationState: 'open', allDivisionsFull: false, ...over }) as PublicTournamentSummary;
const all = [t('2027-03-07'), t('2027-03-14', { ageLabels: ['15U'] }), t('2027-03-21', { allDivisionsFull: true }), t('2027-04-11', { registrationState: 'not_yet_open' })];
const slugs = (qs: string) => filterTournaments(all, new URLSearchParams(qs), '2027-03-14').items.map((x) => x.slug);

it('filters the saved tournaments like the API does', () => {
  expect(slugs('')).toEqual(['2027-03-14', '2027-03-21', '2027-04-11']); // ends today still counts as upcoming
  expect(slugs('when=past')).toEqual(['2027-03-07']);
  expect(slugs('when=all&ageLabel=15U')).toEqual(['2027-03-14']);
  expect(slugs('when=all&q=SERIES 2027-04')).toEqual(['2027-04-11']);
  expect(slugs('when=all&venue=elsewhere')).toEqual([]);
  expect(slugs('availability=open')).toEqual(['2027-03-14']);
  expect(slugs('availability=full')).toEqual(['2027-03-21']);
  const page2 = filterTournaments(all, new URLSearchParams('when=all&page=2&pageSize=3'), '2027-03-14');
  expect([page2.items.length, page2.total]).toEqual([1, 4]);
});

it('maps API paths to saved files and refuses to send anything', async () => {
  expect(staticFile('/content/news?key=demo-welcome')).toBe('/data/content/news/demo-welcome.json');
  expect(staticFile('/tournaments?when=all')).toBe('/data/tournaments.json');
  expect((await staticFetch('/contact', { method: 'POST' })).status).toBe(503);
});
