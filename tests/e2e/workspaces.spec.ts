import { expect, test, type Page } from '@playwright/test';

async function command(page: Page, value: string) {
  const input = page.getByLabel('Command input');
  await input.fill(value);
  await input.press('Enter');
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error; });
  await page.goto('/');
});

test('demo can switch, merge, inspect and reset without earning XP', async ({ page }) => {
  await page.getByRole('button', { name: 'git switch feature/login' }).click();
  await expect(page.locator('.demo form span')).toHaveText('feature/login');
  await page.getByRole('button', { name: 'git merge main' }).click();
  await expect(page.getByRole('log')).toContainText('Merge made');
  await page.getByRole('button', { name: 'Initial commit' }).click();
  await expect(page.locator('.commit-info')).toContainText('Initial commit');
  await page.getByText('Reset demo').click();
  await expect(page.getByRole('log')).not.toContainText('Merge made');
  await expect(page.locator('.demo form span')).toHaveText('main');
  await expect(page.getByText('0 XP', { exact: true })).toBeVisible();
});

test('mode navigation, reference and home preserve sandbox and lesson work', async ({ page }) => {
  await page.getByText('Start Learning').click();
  await command(page, 'git init');
  await page.getByRole('button', { name: 'Sandbox' }).click();
  await page.getByText('Python CLI Starter', { exact: true }).click();
  await command(page, 'touch draft.txt');
  await page.getByText('Git Playground', { exact: true }).click();
  await page.getByText('Open Playground').click();
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Learn', exact: true }).click();
  await expect(page.getByText(/Repository initialized!/i)).toBeVisible();
  await page.getByRole('button', { name: 'Git Reference' }).click();
  await page.getByText('Try in Playground').first().click();
  await expect(page.getByLabel('Command input')).not.toHaveValue('');
  await expect(page.getByText('draft.txt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByText('draft.txt', { exact: true })).toHaveCount(0);
  await expect(page.getByText('py-cli', { exact: true })).toBeVisible();
});

test('shared URL opens sender repository', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByText('Open Playground').click();
  await command(page, 'touch shared.txt');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByText('Share URL copied!')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.getByText('shared.txt', { exact: true })).toBeVisible();
});

for (const width of [375, 768, 1440]) {
  test('learning and theme at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.getByLabel('Toggle color theme').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.getByText('Start Learning').click();
    if (width < 1024) {
      await page.getByTitle('Toggle Left Sidebar').click();
      await expect(page.getByText('Learning Path', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByTitle('Toggle Repository Inspector').click();
      await expect(page.getByText('README.md', { exact: true })).toBeVisible();
      await page.getByTitle('Toggle Repository Inspector').click();
    }
    await page.getByRole('button', { name: 'Hint', exact: true }).click();
    await page.getByRole('button', { name: 'Hint', exact: true }).click();
    await page.getByRole('button', { name: 'git init', exact: true }).click();
    const input = page.getByLabel('Command input');
    await expect(input).toHaveValue('git init');
    await input.press('Enter');
    await page.getByText('Next Lesson').click();
    await expect(page.getByRole('heading', { name: 'Inspect the Three Areas' })).toBeVisible();
    await expect(input).toBeInViewport();
  });
}
