import { type Page, expect, test } from '@playwright/test';

// The table of 6 players on the smallest phone: what a component test cannot
// see, as it has no layout.
test.use({ viewport: { width: 360, height: 640 } });

const hand = (page: Page) => page.getByRole('group', { name: 'Your hand' });
const groups = (page: Page) => page.getByRole('region', { name: 'Groups on the table' });

/** The hand and both buttons are fully in the window, and no tile is cut off. */
async function expectAllVisible(page: Page) {
  await expect(hand(page)).toBeInViewport({ ratio: 1 });
  // After the lay down of this turn, 'Lay down' reads 'Change'.
  for (const name of [/^(Lay down|Change)$/, /^Discard(?! pile)/]) {
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
  // The lines below the name: cards and points, then milestone and flags.
  const tiles = page.getByRole('list', { name: 'Opponents, in the order of play' });
  await expect(tiles.getByText(/^12 cards · 1\d\d pts$/)).toHaveCount(5);
  const cut = await tiles
    .locator('li > * > span:not(:first-child)')
    .evaluateAll((lines) => lines.filter((line) => line.scrollWidth > line.clientWidth).length);
  expect(cut).toBe(0);
}

for (const scene of ['group-6', 'group-flip-6']) {
  test(`${scene} keeps the hand and the buttons in view`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as Ana' }).click();
    await expect(page.getByRole('button', { name: /^Express/ })).toBeVisible();
    // The scene whose hand holds the milestone, in the play step.
    await page.goto(`/#/table?scene=${scene}-ready`);
    await expectAllVisible(page);
    await page.screenshot({ path: test.info().outputPath(`${scene}.png`) });

    await page.getByRole('button', { name: /^Lay down/ }).click();
    await page.getByRole('button', { name: 'Auto-arrange' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^Lay down/ })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectAllVisible(page);
    await page.screenshot({ path: test.info().outputPath(`${scene}-laid-down.png`) });

    // A card held at the bottom edge of the groups scrolls them.
    const area = groups(page);
    const box = (await area.boundingBox())!;
    const card = (await hand(page).getByRole('button').last().boundingBox())!;
    await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4, { steps: 5 });
    await expect.poll(() => area.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.mouse.up();
  });
}
