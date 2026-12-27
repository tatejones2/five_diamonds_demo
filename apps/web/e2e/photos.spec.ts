import { expect, test } from '@playwright/test';
import { expectNoA11yViolations, login } from './helpers';

test('admin adds, reorders, hides and deletes homepage photos', async ({ page }) => {
  await page.goto('/');
  const photo = await page.screenshot(); // any real PNG will do
  await login(page, 'admin');
  await page.goto('/admin/homepage-photos');
  await page.getByRole('button', { name: 'Add photos' }).click();
  const dlg = page.getByRole('dialog');
  const png = (name: string) => ({ name, mimeType: 'image/png', buffer: photo });
  await dlg.getByLabel('Photos to upload').setInputFiles([png('a.png'), png('b.png'), { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not a photo') }]);
  for (const [i, text] of ['First photo', 'Second photo'].entries()) await dlg.getByLabel('Description').nth(i).fill(text);
  await dlg.getByRole('button', { name: 'Upload 3 photos' }).click();
  await expect(dlg.getByText("That file isn't a JPG, PNG or WebP photo.")).toBeVisible();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: /^Move up\s*: Second photo/ }).press('Enter');
  await expect(page.getByText('1. Second photo')).toBeVisible();

  await page.goto('/');
  const show = page.getByRole('region', { name: 'Tournament photos' });
  await expect(show.getByRole('img', { name: 'Second photo' })).toBeVisible();
  await expect(show.getByRole('button')).toHaveCount(3);
  await show.getByRole('button', { name: 'Pause slideshow' }).click();
  await show.getByRole('button', { name: 'Next photo' }).click();
  await expect(show.getByRole('img', { name: 'First photo' })).toBeVisible();
  await show.getByRole('button', { name: 'Next photo' }).click(); // loops
  await expect(show.getByRole('img', { name: 'Second photo' })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto('/admin/homepage-photos');
  await page.getByRole('button', { name: /^Hide\s*: First photo/ }).click();
  await expect(page.getByText('Hidden')).toBeVisible();
  await page.getByRole('button', { name: /^Delete\s*: Second photo/ }).click();
  await dlg.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.getByText('1. First photo')).toBeVisible();
  await page.reload();
  await expect(page.locator('main').getByText('Second photo')).toHaveCount(0);
});

test('staff who are not admins cannot open homepage photos', async ({ page }) => {
  await login(page, 'director');
  await page.goto('/admin');
  await expect(page.getByRole('link', { name: 'Tournaments' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Homepage photos' })).toHaveCount(0);
  await page.goto('/admin/homepage-photos');
  await expect(page.getByText('Only admins can manage homepage photos.')).toBeVisible();
});
