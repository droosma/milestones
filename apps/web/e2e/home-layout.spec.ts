import { type Page, expect, test } from '@playwright/test';

const GAMES = ['Milestones', 'Pile-up', 'Blind Dozen', 'Step-up'];
const BUTTONS = ['Find an opponent', 'Play with friends', 'Play the bot'];

/** Offers the games that the engine holds back, so that Home lists them all. */
async function releaseAllGames(page: Page) {
  await page.route(/\/packages\/engine\/src\/modes\.ts/, async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const unreleased = /(UNRELEASED[^=]*= (?:\/\*.*?\*\/ )?new Set\()\[[^\]]*\]/;
    expect(source).toMatch(unreleased);
    const released = source.replace(unreleased, '$1[]');
    await route.fulfill({ response, body: released });
  });
}

async function expectButtonsInView(page: Page) {
  const tabs = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  expect(tabs.y + tabs.height).toBeLessThanOrEqual(page.viewportSize()!.height + 0.5);
  for (const name of BUTTONS) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = (await button.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(tabs.y + 0.5);
  }
}

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 664],
  [390, 844],
] as const) {
  test(`the start buttons of Home stay in view at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await releaseAllGames(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as Ana' }).click();
    for (const name of GAMES) {
      const card = page.getByRole('button', { name: new RegExp(`^${name}`) });
      await card.click();
      await expect(card).toHaveAttribute('aria-expanded', 'true');
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectButtonsInView(page);
      await page.screenshot({ path: test.info().outputPath(`${name}-top.png`) });

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expectButtonsInView(page);
      const last = page.getByRole('button', { name: /^Step-up/ }).locator('..');
      const start = (await page
        .getByRole('button', { name: BUTTONS[0]!, exact: true })
        .boundingBox())!;
      const end = (await last.boundingBox())!;
      expect(end.y + end.height).toBeLessThanOrEqual(start.y + 0.5);
      await page.screenshot({ path: test.info().outputPath(`${name}-end.png`) });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
    }
  });
}

test('every option of the open game is reached above the start buttons', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await releaseAllGames(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  for (const name of GAMES) {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    const options = [
      ...(await page.getByRole('radiogroup').locator('label').all()),
      page.getByRole('switch', { name: 'Race' }),
      page.getByRole('combobox', { name: 'Bots:' }),
    ];
    if (name !== 'Step-up') {
      options.push(page.getByRole('link', { name: `How to play ${name}` }));
    }
    if (name === 'Pile-up') {
      options.push(page.getByRole('switch', { name: 'Pass on draw cards' }));
    }
    for (const option of options) {
      await option.focus();
      await option.click({ trial: true });
    }
  }
});

test('a failed start shows above the pinned buttons of a page that scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await releaseAllGames(page);
  await page.route(
    (url) => url.pathname === '/api/games',
    async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 500, json: {} });
      } else {
        await route.continue();
      }
    },
  );
  await page.addInitScript(() => localStorage.setItem('milestones.botLevel', 'normal'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  const playBot = page.getByRole('button', { name: 'Play the bot', exact: true });
  await expect(playBot).toBeInViewport({ ratio: 1 });
  const at = (await playBot.boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);

  const failure = page.getByRole('alert');
  await expect(failure).toHaveText('Could not create the game. Try again.');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBeGreaterThan(0);
  await expect(failure).toBeInViewport({ ratio: 1 });
  await expectButtonsInView(page);
  const box = (await failure.boundingBox())!;
  const button = (await page
    .getByRole('button', { name: BUTTONS[0]!, exact: true })
    .boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(button.y + 0.5);
  await page.screenshot({ path: test.info().outputPath('failed-start.png') });
});
