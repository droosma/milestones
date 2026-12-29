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

/** Every group of the scene is one line, and takes your Wild by a tap and by a
 *  drag. On a wide window all of them are fully in view. */
for (const [width, height] of [
  [360, 640],
  [390, 664],
  [1366, 650],
  [1440, 900],
] as const) {
  for (const players of [3, 4, 6]) {
    test(`${players} players with full groups at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones · Express/ })).toBeVisible();
      await page.goto(`/#/table?scene=group-${players}-full`);
      const lines = page.locator('[data-zone="melds"][role="group"] > *');
      await expect(lines).toHaveCount(2 * players);
      // One line: the cards of a group all stand at the same height.
      const wrapped = await lines.evaluateAll(
        (groups) =>
          groups.filter(
            (group) =>
              new Set(
                [...group.querySelectorAll('[data-card]')].map(
                  (card) => card.getBoundingClientRect().top,
                ),
              ).size !== 1,
          ).length,
      );
      expect(wrapped).toBe(0);
      if (width >= 900) {
        for (const line of await lines.all()) {
          await expect(line).toBeInViewport({ ratio: 1 });
        }
      }

      const wild = hand(page).getByRole('button', { name: 'wild' });
      await wild.click();
      const targets = page.getByRole('button', { name: /^Hit / });
      await expect(targets).toHaveCount(2 * players);
      // A tap and a drag both find each target under the pointer.
      for (const target of await targets.all()) {
        await target.click({ trial: true });
      }
      const last = targets.last();
      await last.scrollIntoViewIfNeeded();
      const from = (await wild.boundingBox())!;
      const to = (await last.boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
      await page.mouse.up();
      await expect(wild).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath('full.png') });
    });
  }
}

// In Flip each column also holds the row with the other side of a hand.
for (const [width, height] of [
  [1366, 650],
  [1440, 900],
] as const) {
  test(`full Flip groups are in view at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as Ana' }).click();
    await expect(page.getByRole('button', { name: /^Milestones · Express/ })).toBeVisible();
    await page.goto('/#/table?scene=group-flip-6-full');
    const tiles = page
      .getByRole('list', { name: 'Opponents, in the order of play' })
      .getByRole('button');
    await expect(tiles).toHaveCount(5);
    const lines = page.locator('[data-zone="melds"][role="group"] > *');
    await expect(lines).toHaveCount(12);
    for (const [at, tile] of (await tiles.all()).entries()) {
      await tile.click();
      await expect(tile).toHaveAttribute('aria-pressed', 'true');
      for (const line of await lines.all()) {
        await expect(line).toBeInViewport({ ratio: 1 });
      }
      await page.screenshot({ path: test.info().outputPath(`flip-full-${at}.png`) });
    }
  });
}

test('a long group overlaps and stays in its column', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  await expect(page.getByRole('button', { name: /^Milestones · Express/ })).toBeVisible();
  await page.goto('/#/table?scene=group-6-long');
  const areas = page.locator('[data-zone="melds"][role="group"]');
  await expect(areas).toHaveCount(6);
  const found = await areas.evaluateAll((columns) =>
    columns.map((column) => {
      const bounds = column.parentElement!.getBoundingClientRect();
      const long = [...column.firstElementChild!.querySelectorAll('[data-card]')].map((card) =>
        card.getBoundingClientRect(),
      );
      return {
        cards: long.length,
        lines: new Set(long.map((card) => card.top)).size,
        overlaps: long[1]!.left < long[0]!.right,
        outside: [...column.querySelectorAll('[data-card]')].filter((card) => {
          const box = card.getBoundingClientRect();
          return box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5;
        }).length,
      };
    }),
  );
  // Your own groups stand beside the piles, which has room for all 12 cards.
  const opponents = found.filter((_, at) => at < 5);
  expect(opponents).toEqual(Array(5).fill({ cards: 12, lines: 1, overlaps: true, outside: 0 }));
  expect(found[5]).toMatchObject({ cards: 12, lines: 1, outside: 0 });
  await page.screenshot({ path: test.info().outputPath('long.png') });
});

for (const scene of ['group-6', 'group-flip-6']) {
  test(`${scene} keeps the hand and the buttons in view`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as Ana' }).click();
    await expect(page.getByRole('button', { name: /^Milestones · Express/ })).toBeVisible();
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
