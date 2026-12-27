import AxeBuilder from '@axe-core/playwright';
import { expect, type Cookie, type Page } from '@playwright/test';

export const DEMO_PASSWORD = 'demo-password-2026';

// The API allows 8 sign-ins a minute, so each account signs in once and later tests reuse its session.
const sessions = new Map<string, Cookie[]>();

export async function login(page: Page, who: string) {
  const saved = sessions.get(who);
  if (saved) {
    await page.context().clearCookies();
    await page.context().addCookies(saved);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard/);
    return;
  }
  await page.goto('/auth/login');
  await page.getByLabel('Email').fill(`${who}@demo.5diamonds.invalid`);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/dashboard/);
  sessions.set(who, await page.context().cookies());
}

export async function expectNoA11yViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const serious = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
}

export async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}
