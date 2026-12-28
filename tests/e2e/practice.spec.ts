import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error; });
  await page.goto('/');
});

test('reveal one step, accept equivalent commands, preserve checks after clear and update on unstage', async ({page}) => {
  await page.getByText('Start Learning').click();
  await page.getByText('Your First Commit', {exact:true}).click();
  await page.getByRole('button', {name:'Hide commands'}).click();
  await expect(page.getByText('Reveal command')).toHaveCount(2);
  await page.getByRole('button', {name:'Reveal step 2'}).click();
  await expect(page.getByText('Reveal command')).toHaveCount(1);
  const input = page.getByLabel('Command input');
  await expect(input).toHaveValue('');
  await input.fill('git add .');
  await input.press('Enter');
  const current = page.locator('.guide li[aria-current="step"]');
  await expect(current).toContainText('Save the staged file');
  await page.getByTitle('Clear terminal (Ctrl+L)').click();
  await expect(current).toContainText('Save the staged file');
  await page.getByRole('button', {name:'Unstage index.html'}).click();
  await expect(current).toContainText('Choose index.html');
  await page.getByRole('button', {name:'Stage index.html',exact:true}).click();
  await page.getByRole('button', {name:'Show commands'}).click();
  await current.getByRole('button').click();
  await input.press('Enter');
  await expect(page.getByText('Lesson complete',{exact:true})).toBeVisible();
});

test('preview and commit the staged version while keeping a later edit', async ({page}) => {
  await page.getByText('Open Playground').click();
  await page.getByText('style.css', {exact:true}).last().click();
  const editor = page.getByLabel('Code editor for style.css');
  await expect(editor).toBeVisible();
  await editor.fill('body { color: pink; }');
  await page.getByRole('button', {name:'Staging', exact:true}).click();
  const staged = page.getByRole('region',{name:'Staging area'});
  const working = page.getByRole('region',{name:'Working directory'});
  await staged.getByTitle('Review style.css').click();
  await working.getByTitle('Review style.css').click();
  await expect(staged).toContainText('Later edits');
  await expect(staged).toContainText('background');
  await expect(staged).not.toContainText('pink');
  await expect(working).toContainText('pink');
  await page.getByLabel('Commit message').fill('Apply "dark" theme');
  await page.getByText('Insert commit command').click();
  await expect(staged).toContainText('style.css');
  await page.getByLabel('Command input').press('Enter');
  await expect(staged).toContainText('Nothing staged');
  await expect(working).toContainText('pink');
  await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByText('Apply "dark" theme',{exact:true}).first()).toBeVisible();
});

test('mobile inspector opens the chosen file and closes over the editor', async ({page}) => {
  await page.setViewportSize({width:375,height:740});
  await page.getByText('Start Learning').click();
  await page.getByTitle('Toggle Repository Inspector').click();
  await page.getByText('index.html',{exact:true}).click();
  await expect(page.getByLabel('Code editor for index.html')).toBeInViewport();
  await page.getByTitle('Toggle Repository Inspector').click();
  await page.getByRole('region', {name:'Working directory'}).getByText('README.md',{exact:true}).click();
  await expect(page.getByLabel('Code editor for README.md')).toBeInViewport();
  await expect(page.getByLabel('Close sidebar')).toHaveCount(0);
});

test('keeping the current price still advances the merge guide', async ({page}) => {
  await page.getByText('Start Learning').click();
  await page.getByText('Resolve a Merge Conflict', {exact:true}).click();
  const input = page.getByLabel('Command input');
  await input.fill('git merge feature/pricing');
  await input.press('Enter');
  await page.getByText('Open Files',{exact:true}).click();
  await page.getByRole('button',{name:/Accept Current/}).click();
  await page.getByRole('button',{name:'Stage File',exact:true}).click();
  await page.getByRole('button',{name:'Guide',exact:true}).click();
  await expect(page.locator('.guide li[aria-current="step"]')).toContainText('git commit');
  await page.locator('.guide li[aria-current="step"] button').click();
  await input.press('Enter');
  await expect(page.getByText('Lesson complete',{exact:true})).toBeVisible();
});
