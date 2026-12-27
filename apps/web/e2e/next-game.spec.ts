import type { PublicGame, PublicSchedule, PublicTournamentDetail } from '@fd/shared';
import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, expectNoHorizontalScroll } from './helpers';

// The answers from the server are swapped in the browser, so each state shows without touching any data.
const SLUG = 'demo-spring-opener';
const NOW = new Date('2027-03-06T14:45:00Z'); // Saturday 9:45 AM Eastern
const at = (time: string, day = '2027-03-06') => new Date(`${day}T${time}:00-05:00`).toISOString();

const field = (n: number) => ({ id: `f${n}`, name: `Field ${n}`, venueId: 'v', venueName: 'New Market Civitan Park', venueSlug: 'new-market' });
const team = (name: string) => ({ id: name, name, city: null, state: null });
let count = 0;
const game = (startsAt: string, over: Partial<PublicGame> = {}): PublicGame => ({
  id: `g${++count}`, divisionId: 'd7', divisionName: '7U', stage: 'pool', poolLabel: null, label: null, startsAt, durationMinutes: 90, field: field(1),
  home: team('Sample Hawks'), away: team('Sample Owls'), homePlaceholder: null, awayPlaceholder: null, status: 'scheduled', resultType: 'played',
  homeScore: null, awayScore: null, winner: null, updatedAt: NOW.toISOString(), bracketRoundName: null, ...over,
});
const eight = { divisionId: 'd8', divisionName: '8U' };

async function show(page: Page, games: PublicGame[], opts: { status?: PublicTournamentDetail['status']; unposted?: string[] } = {}) {
  await page.clock.setFixedTime(NOW);
  await page.route(`**/api/tournaments/${SLUG}`, async (route) => {
    const t = (await (await route.fetch()).json()) as PublicTournamentDetail;
    const divisions = ['7', '8', '9'].map((n) => ({ ...t.divisions[0]!, id: `d${n}`, name: `${n}U`, ageLabel: `${n}U` }));
    await route.fulfill({ json: { ...t, divisions, venues: t.venues.slice(0, 1), status: opts.status ?? 'in_progress', registrationState: 'closed', startsOn: '2027-03-06', endsOn: '2027-03-07', schedulePublishedAt: games.length ? NOW.toISOString() : null } });
  });
  await page.route(`**/api/tournaments/${SLUG}/games`, (route) =>
    route.fulfill({ json: { tournamentId: 't', publishedAt: games.length ? NOW.toISOString() : null, versionNumber: 1, lastUpdatedAt: null, games, unpostedDivisionIds: opts.unposted ?? [] } satisfies PublicSchedule }),
  );
  await page.goto(`/tournaments/${SLUG}`);
}
const box = (page: Page, heading: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

test.describe('next game box @phone', () => {
  test('canceled, finished, not posted, and no more games', async ({ page }) => {
    await show(page, [game(at('09:30'))], { status: 'canceled' });
    await expect(box(page, 'Tournament canceled')).toContainText('This tournament has been canceled.');

    await show(page, [game(at('09:30'))], { status: 'completed' });
    await expect(box(page, 'Tournament complete').getByRole('link')).toHaveAttribute('href', `/tournaments/${SLUG}/scores`);

    await show(page, [], { unposted: ['d7'] });
    await expect(box(page, 'Schedule not posted yet')).toContainText("Game times will show here once they're posted.");
    await expect(page.getByLabel('Division', { exact: true })).toHaveCount(0);

    await show(page, [game(at('08:00'), { status: 'final', homeScore: 3, awayScore: 1 }), game(at('11:00'), { status: 'canceled' })]);
    await expect(box(page, 'No more games scheduled').getByRole('link')).toHaveAttribute('href', `/tournaments/${SLUG}/scores`);
    await expectNoA11yViolations(page);
  });

  test('live games: three at most, then a link to the rest', async ({ page }) => {
    await show(page, [1, 2, 3, 4, 5].map((n) => game(at('09:30'), { status: 'in_progress', field: field(n), homeScore: n, awayScore: 0 })));
    const live = box(page, 'Playing now');
    await expect(live.getByRole('listitem')).toHaveCount(3);
    await expect(live.getByRole('listitem').first()).toHaveText(/Sample Owls0Sample Hawks17U · Field 1/);
    await expect(live.getByRole('link', { name: '+ 2 more' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test('next games: day, delay, unknown teams, unmarked start, and the link to the schedule', async ({ page }) => {
    await show(page, [game(at('09:30')), game(at('11:00'))]);
    await expect(box(page, 'Next game')).toContainText('Scheduled for 9:30 AM');
    await expect(box(page, 'Next game').getByRole('listitem')).toHaveCount(1);

    await show(page, [game(at('11:00'), { status: 'delayed' })]);
    await expect(box(page, 'Next game')).toContainText('Today, 11:00 AM · Delayed');

    // The finished game's day is the one the Schedule tab would open on by itself.
    const final = game(at('09:00', '2027-03-07'), { home: null, homePlaceholder: 'Winner of Game 5' });
    await show(page, [game(at('08:00'), { status: 'final' }), final]);
    await expect(box(page, 'Next game')).toContainText('Winner of Game 5');
    await expect(box(page, 'Next game')).toContainText('Tomorrow, 9:00 AM');
    await expectNoA11yViolations(page);
    await box(page, 'Next game').getByRole('listitem').getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'Sunday, March 7, 2027' })).toBeVisible();
    await expect(page.locator(`#game-${final.id}`)).toBeInViewport();
    await expectNoA11yViolations(page);
  });

  test('division choice filters, lasts across tabs and reloads, and says when that division is not posted', async ({ page }) => {
    await show(page, [game(at('11:00')), game(at('13:00'), eight)], { unposted: ['d9'] });
    const pick = page.getByLabel('Division', { exact: true });
    await expect(pick.getByRole('option')).toHaveText(['All divisions', '7U', '8U', '9U']);
    await pick.selectOption('8U');
    await expect(box(page, 'Next game')).toContainText('Today, 1:00 PM');
    const tabs = page.getByRole('navigation', { name: 'Tournament sections' });
    await tabs.getByRole('link', { name: 'Teams' }).click();
    await tabs.getByRole('link', { name: 'Overview' }).click();
    await expect(pick).toHaveValue('d8');
    await page.reload();
    await expect(pick).toHaveValue('d8');
    await pick.selectOption('9U');
    await expect(box(page, 'Schedule not posted yet')).toBeVisible();
  });

  test('a failed load can be tried again, without hiding the rest of the page', async ({ page }) => {
    await show(page, [game(at('11:00'))]);
    let down = true;
    await page.route(`**/api/tournaments/${SLUG}/games`, (route) => (down ? route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_FAILED', message: 'x' } } }) : route.fallback()));
    await page.reload();
    await expect(box(page, "Couldn't load games")).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Divisions' })).toBeVisible();
    down = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(box(page, 'Next game')).toContainText('Today, 11:00 AM');
  });

  test('sits above Divisions on phones and below the buttons on wide screens', async ({ page, isMobile }) => {
    await show(page, [game(at('11:00'))]);
    const top = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!.y;
    await expect(box(page, 'Next game')).toBeVisible();
    const y = await top(page.getByRole('heading', { name: 'Next game' }));
    if (isMobile) expect(y).toBeLessThan(await top(page.getByRole('heading', { name: 'Divisions' })));
    else expect(y).toBeGreaterThan(await top(page.locator('aside').getByRole('link', { name: 'Brackets' })));
  });
});
