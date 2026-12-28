import { expect, test } from '@playwright/test';

test('complete every lesson through the guide and resolve a conflict in Files', async ({page}) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(4000);
  page.on('pageerror', error => { throw error; });
  await page.goto('/');
  await page.getByText('Start Learning').click();
  for (let lesson = 1; lesson <= 24; lesson++) {
    await expect(page.locator('.guide-label')).toContainText('Lesson ' + lesson + ' of 24');
    const step = page.locator('.guide [aria-current=step] button');
    for (let count = 0; count < 6; count++) {
      if (await page.getByText('Lesson complete', { exact: true }).isVisible()) break;
      if (await page.getByText('Open Files', {exact:true}).isVisible()) {
        await page.getByText('Open Files', {exact:true}).click();
        await page.getByRole('button', { name: /Accept Incoming/ }).click();
        await page.getByRole('button', { name: 'Guide', exact: true }).click();
      }
      await step.click();
      await expect(page.getByLabel('Command input')).not.toHaveValue('');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await expect(page.locator('.guide [aria-current=step] button, .guide-goal').first()).toBeVisible();
    }
    if (lesson < 24) await page.getByText('Next Lesson').click();
    else await expect(page.getByText('View Progress', {exact:true})).toBeVisible();
  }
});

test('recover from an incorrect command, review the graph, and reset', async ({page}) => {
  await page.setViewportSize({width:375, height:740});
  await page.goto('/');
  await page.getByText('Start Learning').click();
  const input = page.getByLabel('Command input');
  await input.fill('git initt');
  await input.press('Enter');
  await expect(page.getByRole('log')).toContainText('not a git command');
  await page.getByText('Verify Solution').click();
  await expect(page.getByRole('status')).toContainText('git init');
  await page.getByRole('button',{name:'git init', exact:true}).click();
  await input.press('Enter');
  await page.getByText('View commit graph').click();
  await expect(page.getByText(/Repository initialized — no commits yet/)).toBeVisible();
  await page.getByRole('button',{name:'Reset', exact:true}).click();
  await expect(page.getByRole('button',{name:'git init', exact:true})).toBeVisible();
  await expect(page.getByRole('log')).not.toContainText('git initt');
});
