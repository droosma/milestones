import { type Browser, type Page, expect, test } from '@playwright/test';

/** A player of their own: a new context has its own storage, so the name and
 *  the seat token of one player are not those of the other. */
async function newPlayer(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

async function enterName(page: Page, name: string): Promise<void> {
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Continue' }).click();
}

const hand = (page: Page) => page.getByRole('group', { name: 'Your hand' }).getByRole('button');
const drawPile = (page: Page) => page.getByRole('button', { name: /^Draw pile/ });
const discardPile = (page: Page) => page.getByRole('button', { name: /^Discard pile/ });

test('two players share a game, take a turn and survive a reload', async ({
  browser,
}, testInfo) => {
  const ana = await newPlayer(browser);
  await ana.goto('/');
  await ana.getByRole('button', { name: 'Play as Ana' }).click();
  await ana.getByRole('button', { name: /^Express/ }).click();
  await ana.getByRole('button', { name: 'Play a friend' }).click();
  await enterName(ana, 'Ana');
  await expect(ana.getByRole('heading', { name: 'Waiting for your friend' })).toBeVisible();
  const link = await ana.getByText(/#\/game\//).innerText();

  const ben = await newPlayer(browser);
  await ben.goto(link);
  await ben.getByRole('button', { name: 'Play as Ben' }).click();
  await enterName(ben, 'Ben');

  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
    await expect(hand(page)).toHaveCount(5);
  }

  // The deal picks who starts: only that player can draw.
  await expect
    .poll(async () => (await drawPile(ana).isEnabled()) !== (await drawPile(ben).isEnabled()))
    .toBe(true);
  const anaStarts = await drawPile(ana).isEnabled();
  const [mover, other] = anaStarts ? [ana, ben] : [ben, ana];
  const moverName = anaStarts ? 'Ana' : 'Ben';

  await drawPile(mover).click();
  await expect(hand(mover)).toHaveCount(6);
  // Not a block: discarding one could skip the turn that the test waits for.
  const card = hand(mover).and(mover.locator(':not([aria-label="block"])')).first();
  const label = await card.getAttribute('aria-label');
  // The next card of the fan covers the middle: tap the strip that shows.
  await card.click({ position: { x: 8, y: 20 } });
  await mover.getByRole('button', { name: `Discard ${label}`, exact: true }).click();
  await expect(hand(mover)).toHaveCount(5);

  await expect(discardPile(other)).toHaveAccessibleName(`Discard pile, top card ${label}`);
  await expect(other.getByText(`${moverName} discarded`)).toBeVisible();
  await expect(drawPile(other)).toBeEnabled();
  await expect(drawPile(mover)).toBeDisabled();

  const benCards = await hand(ben).count();
  await ben.reload();
  await expect(ben.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
  await expect(hand(ben)).toHaveCount(benCards);

  for (const [name, page] of [
    ['ana', ana],
    ['ben', ben],
  ] as const) {
    await page.screenshot({ path: testInfo.outputPath(`${name}-table.png`) });
  }
});
