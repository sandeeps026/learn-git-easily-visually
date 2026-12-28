import { expect, test } from '@playwright/test';

test('user journey: landing page -> first lesson -> verify -> sandbox', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Finally, understand Git.' })).toBeVisible();

  await page.getByRole('button', { name: 'Start Learning' }).click();
  await expect(page.getByRole('heading', { name: 'Initialize a Repository' })).toBeVisible();

  const cmdInput = page.getByLabel('Command input');
  await cmdInput.fill('git init');
  await cmdInput.press('Enter');

  await page.getByRole('button', { name: 'Verify Solution' }).click();
  await expect(page.getByText(/Repository initialized!/i)).toBeVisible();

  await page.getByRole('button', { name: 'Sandbox' }).click();
  await expect(page.getByText('Starter Templates')).toBeVisible();
});
