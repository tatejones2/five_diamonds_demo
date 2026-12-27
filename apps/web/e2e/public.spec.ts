import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, expectNoHorizontalScroll } from './helpers';

test.describe('public visitor @phone', () => {
  test('finds this weekend and reads game cards, bracket and standings without login', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('link', { name: 'Game Day' }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/game-day/);
    await page.getByRole('navigation', { name: 'DEMO Fall Classic quick links' }).getByRole('link', { name: 'Schedule' }).click();
    await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
    const cards = page.getByRole('article');
    await expect(cards.first()).toBeVisible();
    await expect(cards.getByText('DEMO Riverside Park · Field 1').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);

    await page.getByRole('link', { name: 'Brackets' }).click();
    await expect(page.getByRole('heading', { name: '10U Championship Bracket' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);

    await page.getByRole('link', { name: 'Standings' }).click();
    await expect(page.getByText('Unofficial').first()).toBeVisible();
    await expectNoA11yViolations(page);

    await page.getByRole('link', { name: 'Updates' }).click();
    await expect(page.getByText('DEMO: Lightning watch this afternoon').first()).toBeVisible();
  });

  test('More pages have real text, and their buttons open the contact form on the right topic', async ({ page }) => {
    for (const path of ['/about', '/rules', '/faq', '/sponsorship', '/get-involved']) {
      await page.goto(path);
      await expect(page.locator('main .prose-fd, main details').first()).toBeAttached();
      await expect(page.locator('main')).not.toContainText(/\[DEMO/);
      await expectNoHorizontalScroll(page);
      await expectNoA11yViolations(page);
    }
    await page.getByRole('link', { name: 'Send us a message' }).click();
    await expect(page.getByLabel('Topic')).toHaveValue('get_involved');
    await page.goto('/contact?topic=nonsense');
    await expect(page.getByLabel('Topic')).toHaveValue('general');
  });

  test('draft tournaments are not reachable by slug', async ({ page }) => {
    await page.goto('/tournaments/demo-winter-showcase');
    await expect(page.getByText('Not found')).toBeVisible();
  });

  test('tournament search filters by age group', async ({ page }) => {
    await page.goto('/tournaments');
    await expect(page.getByRole('link', { name: 'DEMO Spring Opener' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Search' })).toHaveCount(1);
    // Phones keep the filters behind a button that counts the active ones.
    const filters = page.getByRole('button', { name: /^Filters/ });
    if (await filters.isVisible()) {
      await expect(page.getByLabel('Age group')).toBeHidden();
      await filters.click();
    }
    await page.getByLabel('Age group').selectOption('12U');
    if (await filters.isVisible()) await expect(filters).toHaveText('Filters (1)');
    await expect(page.getByRole('link', { name: 'DEMO Fall Classic' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'DEMO Spring Opener' })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('a team opens on its own page from the Teams tab, with names and jersey numbers', async ({ page }) => {
    await page.route(/\/api\/tournaments\/walker-mill-classic\/teams\/.+/, async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: { ...(await r.json()), roster: [{ playerName: 'Sample Player', jerseyNumber: '00' }] } });
    });
    await page.goto('/tournaments/walker-mill-classic/teams');
    await page.getByRole('link', { name: 'Cedar Fork Otters' }).click();
    await expect(page.getByRole('heading', { name: 'Cedar Fork Otters' })).toBeVisible();
    await expect(page.getByRole('row', { name: '00 Sample Player' })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await page.getByRole('link', { name: 'All teams' }).click();
    await expect(page.getByRole('link', { name: 'Cedar Fork Otters' })).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveCount(0);
  });

  test('sample event: live game, matching tabs, and no staff tools when signed out', async ({ page }) => {
    await page.goto('/game-day');
    await expect(page.getByRole('heading', { name: 'Walker Mill Classic' })).toBeVisible();
    await page.goto('/tournaments/walker-mill-classic/scores');
    await expect(page.getByText('Live', { exact: true })).toHaveCount(1);
    for (const tab of ['Overview', 'Schedule', 'Scores', 'Brackets', 'Standings', 'Teams', 'Updates']) {
      const link = page.getByRole('navigation', { name: 'Tournament sections' }).getByRole('link', { name: tab });
      await link.click();
      await page.reload();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(link).toBeInViewport({ ratio: 0.99 });
      await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Generate/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
      await expectNoHorizontalScroll(page);
      await expectNoA11yViolations(page);
    }
  });
});
