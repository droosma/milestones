import { type BrowserContext, type Locator, type Page, expect, test } from '@playwright/test';

const hand = (page: Page) => page.getByRole('group', { name: 'Your hand' }).getByRole('button');
const drawPile = (page: Page) => page.getByRole('button', { name: /^Draw pile/ });
const discardPile = (page: Page) => page.getByRole('button', { name: /^Discard pile/ });

/** The name of a hand card, without the mark that the deal may add to it. */
const cardName = async (card: Locator) =>
  (await card.getAttribute('aria-label'))?.replace(/, can be used$/, '') ?? '';

async function resign(page: Page) {
  await page.getByRole('button', { name: 'Game menu' }).click();
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
}

/** Ana creates an Express game and Ben joins it by its link. One context, as
 *  when one person plays against himself: the tabs share the browser storage,
 *  and each tab keeps its own test player. */
async function startGame(context: BrowserContext) {
  const ana = await context.newPage();
  await ana.goto('/');
  await ana.getByRole('button', { name: 'Play as Ana' }).click();
  await ana.getByRole('button', { name: /^Milestones · Express/ }).click();
  await ana.getByRole('button', { name: 'Play with friends' }).click();
  await ana.getByRole('button', { name: 'Live' }).click();
  await ana.getByRole('button', { name: 'Share a link' }).click();
  await expect(ana.getByRole('heading', { name: 'Waiting for your friend' })).toBeVisible();
  const link = await ana.getByText(/#\/game\//).innerText();

  // Ben is signed out: the link shows the sign-in, which leads back to it.
  const ben = await context.newPage();
  await ben.goto(link);
  await ben.getByRole('button', { name: 'Play as Ben' }).click();
  await expect(ben).toHaveURL(link);
  // The link says first what the game is.
  await expect(ben.getByRole('heading', { name: 'You are invited to a game' })).toBeVisible();
  await ben.setViewportSize({ width: 360, height: 640 });
  for (const name of ['Play', 'No thanks']) {
    await expect(ben.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await ben.screenshot({ path: test.info().outputPath('ben-invited.png') });
  await ben.setViewportSize({ width: 390, height: 844 });
  await ben.getByRole('button', { name: 'Play', exact: true }).click();

  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
    await expect(hand(page)).toHaveCount(5);
  }
  return { ana, ben, link };
}

test('two tabs of one browser sign in, share a game, finish it and play a rematch', async ({
  context,
}, testInfo) => {
  const { ana, ben, link } = await startGame(context);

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
  const card = hand(mover).and(mover.locator(':not([aria-label^="block"])')).first();
  const label = await cardName(card);
  // The next card of the fan covers the middle: tap the strip that shows.
  await card.click({ position: { x: 8, y: 20 } });
  await mover.getByRole('button', { name: `Discard ${label}`, exact: true }).click();
  await expect(hand(mover)).toHaveCount(5);

  await expect(discardPile(other)).toHaveAccessibleName(`Discard pile, top card ${label}`);
  await expect(other.getByText(`${moverName} discarded`)).toBeVisible();
  await expect(drawPile(other)).toBeEnabled();
  await expect(drawPile(mover)).toBeDisabled();

  // A reaction of one tab pops up in both.
  await mover.getByRole('button', { name: 'Send a reaction' }).click();
  await mover.getByRole('button', { name: 'clapping' }).click();
  await expect(other.getByText(`${moverName}: clapping`)).toBeAttached();
  await expect(mover.getByText('You: clapping')).toBeAttached();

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

  await resign(ben);
  await expect(ana.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(ben.getByRole('heading', { name: 'Ana wins' })).toBeVisible();

  // Ben leaves; the request of Ana reaches him on Home.
  await ben.getByRole('button', { name: 'Home' }).click();
  await ana.getByRole('button', { name: 'Rematch Ben' }).click();
  await expect(ana.getByText('Ben sees your request when they open Milestones')).toBeVisible();
  // The newest first: the local database can hold requests of earlier runs.
  await expect(ben.getByText('Ana wants a rematch').first()).toBeVisible({ timeout: 15_000 });
  await ana.screenshot({ path: testInfo.outputPath('ana-waiting.png') });
  await ben.screenshot({ path: testInfo.outputPath('ben-home-request.png') });
  await ben.getByRole('status').getByRole('button', { name: 'Play' }).first().click();

  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
  }
  expect(ana.url()).toBe(ben.url());
  expect(ben.url()).not.toBe(link);

  // Leave no game open: a player may have five, and the local database keeps them.
  await resign(ben);
  await expect(ben.getByRole('heading', { name: 'Ana wins' })).toBeVisible();
});

test('a player who waits longer than 60 seconds may play on, or the other ends the game', async ({
  context,
}, testInfo) => {
  test.setTimeout(240_000);
  const { ana, ben } = await startGame(context);
  await expect
    .poll(async () => (await drawPile(ana).isEnabled()) !== (await drawPile(ben).isEnabled()))
    .toBe(true);

  const endTurn = async (page: Page) => {
    await drawPile(page).click();
    // The drawn card may sort in front of the others: pick once it is there.
    await expect(hand(page)).toHaveCount(6);
    // Not a block: discarding one could skip the turn that the test waits for.
    const card = hand(page).and(page.locator(':not([aria-label^="block"])')).first();
    const label = await cardName(card);
    await card.click({ position: { x: 8, y: 20 } });
    await page.getByRole('button', { name: `Discard ${label}`, exact: true }).click();
  };
  // Ben is the one who waits long, so it must be his turn.
  if (await drawPile(ana).isEnabled()) {
    await endTurn(ana);
  }
  await expect(drawPile(ben)).toBeEnabled();

  const late = ben.getByText('Take your time, but Ana may now end the game');
  const offer = ana.getByRole('button', { name: 'End game' });
  await expect(late).toBeVisible({ timeout: 75_000 });
  await expect(ana.getByText('Ben has not played for a while')).toBeVisible();
  await ben.screenshot({ path: testInfo.outputPath('ben-late.png') });
  await ana.screenshot({ path: testInfo.outputPath('ana-waiting.png') });
  await offer.click();
  await ana.screenshot({ path: testInfo.outputPath('ana-question.png') });
  // Ben plays on: the question closes and the game goes on.
  await endTurn(ben);
  await expect(ana.getByRole('button', { name: 'Keep waiting' })).toBeHidden();
  await expect(offer).toBeHidden();
  await expect(drawPile(ana)).toBeEnabled();

  await endTurn(ana);
  await expect(offer).toBeVisible({ timeout: 75_000 });
  await offer.click();
  await offer.click();
  await expect(ana.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(ana.getByText('Ben did not respond. Ben gets a strike.')).toBeVisible();
  await expect(ben.getByText('You did not respond in time. You get a strike.')).toBeVisible();
  await ana.screenshot({ path: testInfo.outputPath('ana-result.png') });
  await ben.screenshot({ path: testInfo.outputPath('ben-result.png') });

  await ben.getByRole('button', { name: 'Home' }).click();
  await ben.getByRole('button', { name: 'Stats' }).click();
  await expect(ben.getByRole('region', { name: 'Finishing games' })).toContainText('Strikes');
  await ben.screenshot({ path: testInfo.outputPath('ben-stats.png') });
  await ben.getByRole('button', { name: 'Games' }).click();
  await expect(ben.getByText(/You did not respond in time/).first()).toBeVisible();
  await ben
    .getByRole('region', { name: 'Finished' })
    .screenshot({ path: testInfo.outputPath('ben-games.png') });
});

test('a friend is invited without a link and plays', async ({ context }, testInfo) => {
  const { ana, ben } = await startGame(context);
  await ben.getByRole('button', { name: 'Game menu' }).click();
  await ben.getByRole('button', { name: 'Resign' }).click();
  await ben.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();

  // Friends already after an earlier run, else Ana asks and Ben accepts.
  const add = ana.getByRole('button', { name: 'Add friend' });
  await expect(add.or(ana.getByText('Friends', { exact: true }).first())).toBeVisible();
  const asks = await add.isVisible();
  if (asks) {
    await add.click();
  }
  await ana.getByRole('button', { name: 'Home' }).click();
  await ben.getByRole('button', { name: 'Home' }).click();
  if (asks) {
    await ben.getByRole('button', { name: 'Accept' }).click();
    // Without the answer of the server, Ana may still have no friends.
    await expect(ben.getByText('Ana wants to be friends')).toBeHidden();
  }

  await ana.getByRole('button', { name: /^Milestones · Express/ }).click();
  await ana.getByRole('button', { name: 'Play with friends' }).click();
  const choice = ana.getByRole('dialog');
  await expect(choice.getByRole('button', { name: 'Invite Ben' })).toBeVisible();
  const shots = async (page: Page, name: string) => {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.screenshot({
        path: testInfo.outputPath(`${name}-${width}.png`),
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  };
  await shots(ana, 'choice');
  await choice.getByRole('button', { name: 'Invite Ben' }).click();

  await expect(ana.getByRole('heading', { name: 'Waiting for Ben.' })).toBeVisible();
  await shots(ana, 'waiting');
  await expect(ben.getByText('Ana invites you')).toBeVisible({ timeout: 15_000 });
  await expect(ben).toHaveTitle(/^\(\d+\) Milestones$/);
  await shots(ben, 'home-invite');
  await ben.getByRole('status').getByRole('button', { name: 'Play' }).first().click();

  for (const page of [ana, ben]) {
    await expect(page.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
  }
  expect(ana.url()).toBe(ben.url());
  // Ends the game, so that runs do not fill the limit of open games.
  await ben.getByRole('button', { name: 'Game menu' }).click();
  await ben.getByRole('button', { name: 'Resign' }).click();
  await ben.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await expect(ana.getByRole('heading', { name: 'You win!' })).toBeVisible();
});

test('an Anytime game is played by link', async ({ context }, testInfo) => {
  // New names each run: without friends, and below the limit of open games.
  const run = Date.now() % 1_000_000;
  const open = async (name: string) => {
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
    await page.reload();
    return page;
  };
  const shots = async (page: Page, name: string) => {
    for (const [width, height] of [
      [360, 640],
      [390, 844],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole('button', { name: /^(Share a link|Home)$/ })).toBeInViewport();
      await page.screenshot({
        path: testInfo.outputPath(`${name}-${width}.png`),
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  };

  const ana = await open(`Ada${run}`);
  await ana.getByRole('button', { name: /^Milestones · Express/ }).click();
  await ana.getByRole('button', { name: 'Play with friends' }).click();
  await ana.getByRole('button', { name: 'Anytime' }).click();
  await expect(ana.getByText(/^No friends yet/)).toBeVisible();
  await shots(ana, 'sheet-without-friends');
  await ana.getByRole('button', { name: 'Share a link' }).click();
  await expect(ana.getByText(/^The link works for 7 days/)).toBeVisible();
  await shots(ana, 'link-waiting');
  const link = await ana.getByText(/#\/game\//).innerText();
  // The one who made the link leaves.
  await ana.getByRole('button', { name: 'Home' }).click();

  const ben = await open(`Bea${run}`);
  await ben.goto(link);
  await ben.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(ben.getByRole('heading', { name: 'Express · Anytime · Hand 1' })).toBeVisible();
  await ana.goto(link);
  await expect(ana.getByRole('heading', { name: 'Express · Anytime · Hand 1' })).toBeVisible();

  // Some turns, each with only the player on turn at the table.
  await expect
    .poll(async () => (await drawPile(ana).isEnabled()) !== (await drawPile(ben).isEnabled()))
    .toBe(true);
  let [mover, other] = (await drawPile(ana).isEnabled()) ? [ana, ben] : [ben, ana];
  for (let turn = 0; turn < 4; turn += 1) {
    await drawPile(mover).click();
    await expect(hand(mover)).toHaveCount(6);
    // Not a block: discarding one could skip the turn that comes next.
    const card = hand(mover).and(mover.locator(':not([aria-label^="block"])')).first();
    const label = await cardName(card);
    await card.click({ position: { x: 8, y: 20 } });
    await mover.getByRole('button', { name: `Discard ${label}`, exact: true }).click();
    await expect(drawPile(other)).toBeEnabled();
    [mover, other] = [other, mover];
  }

  await resign(mover);
});

test('Home of a small phone has the race switch and all buttons in view', async ({
  context,
}, testInfo) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  for (const control of [
    page.getByRole('button', { name: /^Milestones · Express/ }),
    page.getByRole('button', { name: /^Milestones · Flip/ }),
    page.getByRole('button', { name: /^Milestones · Standard/ }),
    page.getByRole('switch', { name: 'Race' }),
    page.getByRole('button', { name: 'Find an opponent' }),
    page.getByRole('button', { name: 'Play with friends' }),
    page.getByRole('button', { name: 'Play the bot' }),
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: testInfo.outputPath('home-360.png') });
});

test('two players find each other', async ({ context }, testInfo) => {
  // New names each run: below the limit of open games.
  const run = Date.now() % 1_000_000;
  const open = async (name: string) => {
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
    await page.reload();
    return page;
  };
  /** The screen at three sizes, with `control` in view at each. */
  const shots = async (page: Page, name: string, control: Locator) => {
    for (const [width, height] of [
      [360, 640],
      [390, 844],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(control).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: testInfo.outputPath(`${name}-${width}.png`),
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  };

  const gia = await open(`Gia${run}`);
  const find = gia.getByRole('button', { name: 'Find an opponent' });
  await shots(gia, 'find-home', gia.getByRole('button', { name: 'Play the bot' }));
  await find.click();
  const question = gia.getByRole('dialog');
  await shots(gia, 'find-question', question.getByRole('button', { name: 'Cancel' }));
  await question.getByRole('button', { name: 'Anytime' }).click();
  await question.getByRole('button', { name: 'Search' }).click();
  await expect(
    gia.getByText('Looking for an opponent · Milestones · Express · Anytime'),
  ).toBeVisible();
  await shots(gia, 'find-waiting', gia.getByRole('button', { name: 'Play the bot' }));

  const hal = await open(`Hal${run}`);
  await hal.getByRole('button', { name: 'Find an opponent' }).click();
  await hal.getByRole('dialog').getByRole('button', { name: 'Anytime' }).click();
  await hal.getByRole('dialog').getByRole('button', { name: 'Search' }).click();
  await expect(hal.getByRole('heading', { name: 'Express · Anytime · Hand 1' })).toBeVisible();

  await expect(gia.getByText(`Your game against Hal${run} has started`)).toBeVisible({
    timeout: 15_000,
  });
  await shots(gia, 'find-found', gia.getByRole('button', { name: 'Play the bot' }));
  await gia.getByRole('main').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(gia.getByRole('heading', { name: 'Express · Anytime · Hand 1' })).toBeVisible();
  expect(gia.url()).toBe(hal.url());

  await gia.getByRole('button', { name: 'Game menu' }).click();
  const block = gia.getByRole('button', { name: `Block Hal${run}` });
  await shots(gia, 'find-menu', block);
  await block.click();
  await shots(gia, 'find-block', gia.getByRole('dialog').getByRole('button', { name: 'Cancel' }));
  await gia
    .getByRole('dialog')
    .getByRole('button', { name: `Block Hal${run}` })
    .click();

  await resign(hal);
  await expect(gia.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(gia.getByText(`Hal${run} is blocked`)).toBeVisible();
  await shots(gia, 'find-result', gia.getByRole('button', { name: `Rematch Hal${run}` }));
  await gia.getByRole('button', { name: 'Home' }).click();
  await gia.getByRole('button', { name: 'Friends', exact: true }).click();
  const unblock = gia.getByRole('button', { name: `Unblock Hal${run}` });
  await shots(gia, 'find-blocked', unblock);
  await unblock.click();
  await expect(gia.getByRole('heading', { name: 'Blocked' })).toBeHidden();
});

test('a friend is added by a link', async ({ context }, testInfo) => {
  // No share sheet, so that the link is copied where the test can read it.
  await context.addInitScript(() =>
    Object.defineProperty(navigator, 'share', { value: undefined }),
  );
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const ana = await context.newPage();
  await ana.goto('/');
  await ana.getByRole('button', { name: 'Play as Ana' }).click();
  await ana.getByRole('button', { name: 'Friends', exact: true }).click();
  await ana.getByRole('button', { name: 'Invite a friend' }).click();
  await expect(ana.getByText(/^Link copied/)).toBeVisible();
  const link = await ana.evaluate(() => navigator.clipboard.readText());
  await ana.screenshot({ path: testInfo.outputPath('ana-friends.png') });

  // A new name each run: Ana and Ben may be friends from an earlier one.
  const cas = await context.newPage();
  const name = `C${Date.now() % 100_000_000}`;
  await cas.goto('/');
  await cas.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
  await cas.goto(link);
  await cas.reload();
  await expect(cas.getByRole('heading', { name: 'Ana wants to be friends' })).toBeVisible();
  await cas.screenshot({ path: testInfo.outputPath('cas-link.png') });
  await cas.getByRole('button', { name: 'Accept' }).click();
  await expect(cas.getByRole('button', { name: 'Remove friend Ana' })).toBeVisible();
  await ana.reload();
  await expect(ana.getByRole('button', { name: `Remove friend ${name}` })).toBeVisible();
  await ana.getByRole('button', { name: `Remove friend ${name}` }).click();
  await ana.getByRole('button', { name: 'Remove', exact: true }).click();
  await ana
    .getByRole('button', { name: /^Actions for Link of/ })
    .first()
    .click();
  await ana.getByRole('button', { name: 'Stop', exact: true }).click();
  await ana.getByRole('button', { name: 'Stop link' }).click();
});

test('friends see each other come and go', async ({ context }, testInfo) => {
  // The last part waits until a closed page counts as gone.
  test.setTimeout(240_000);
  const run = Date.now() % 1_000_000;
  const [me, bo, cas, dee, eli] = ['Mia', 'Bo', 'Cas', 'Dee', 'Eli'].map((n) => `${n}${run}`);
  const open = async (name: string, address = '/') => {
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
    await page.goto(address);
    await page.reload();
    return page;
  };
  const mia = await open(me!);
  await mia.getByRole('button', { name: 'Friends', exact: true }).click();
  // Friends by a link, made without opening the app as them.
  await mia.evaluate(
    async ({ owner, others }) => {
      const post = (path: string, player: string, body: object) =>
        fetch(`${path}?dev=${player}`, { method: 'POST', body: JSON.stringify(body) });
      const made = await post('/api/me/friend-links', owner, {});
      const { code } = (await made.json()) as { code: string };
      for (const player of others) await post('/api/friend-link/accept', player, { code });
    },
    { owner: me!, others: [bo!, cas!, dee!] },
  );
  await mia.reload();
  const row = (name: string) => mia.getByRole('listitem').filter({ hasText: name });
  await expect(row(bo!)).toContainText('Friend');

  const boPage = await open(bo!);
  const casPage = await open(cas!);
  await casPage.getByRole('button', { name: /^Milestones · Express/ }).click();
  await casPage.getByRole('button', { name: 'Play with friends' }).click();
  await casPage.getByRole('button', { name: 'Share a link' }).click();
  const link = await casPage.getByText(/#\/game\//).innerText();
  const eliPage = await open(eli!, link);
  await eliPage.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(eliPage.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();

  await expect(row(bo!)).toContainText('Online', { timeout: 40_000 });
  await expect(row(cas!)).toContainText('In a game', { timeout: 40_000 });
  await expect(row(dee!)).not.toContainText(/Online|In a game/);
  await expect(mia.getByRole('listitem').last()).toContainText(dee!);

  const shots = async (name: string) => {
    for (const width of [390, 1440]) {
      await mia.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await mia.screenshot({
        path: testInfo.outputPath(`${name}-${width}.png`),
        animations: 'disabled',
      });
    }
    await mia.setViewportSize({ width: 390, height: 844 });
  };
  await shots('friends');
  await mia.getByRole('button', { name: 'Play', exact: true }).click();
  await mia.getByRole('button', { name: 'Play with friends' }).click();
  await expect(mia.getByRole('dialog')).toContainText('In a game');
  await shots('play-a-friend');
  await mia.getByRole('button', { name: 'Cancel' }).click();
  await mia.getByRole('button', { name: 'Stats' }).click();
  await expect(mia.getByRole('switch', { name: 'Show friends when I am online' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await shots('stats');

  // Bo sees Mia too, until she turns it off.
  await boPage.getByRole('button', { name: 'Friends', exact: true }).click();
  const miaRow = boPage.getByRole('listitem').filter({ hasText: me! });
  await expect(miaRow).toContainText('Online');
  await mia.getByRole('switch', { name: 'Show friends when I am online' }).click();
  await expect(miaRow).not.toContainText('Online', { timeout: 40_000 });

  // Bo closes the page: gone within about two minutes.
  await mia.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(row(bo!)).toContainText('Online');
  await boPage.close();
  await expect(row(bo!)).not.toContainText('Online', { timeout: 130_000 });
  await resign(casPage);
});

test('two players find each other for a live game, and one alone gets the bot', async ({
  context,
}, testInfo) => {
  test.setTimeout(180_000);
  // New names each run: below the limit of open games.
  const run = Date.now() % 1_000_000;
  const open = async (name: string) => {
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
    await page.reload();
    return page;
  };
  const shots = async (page: Page, name: string, control?: Locator) => {
    for (const [width, height] of [
      [360, 640],
      [390, 844],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      if (control) await expect(control).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: testInfo.outputPath(`${name}-${width}.png`),
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  };
  const ask = async (page: Page) => {
    await page.getByRole('button', { name: 'Find an opponent' }).click();
    const question = page.getByRole('dialog');
    await question.getByRole('button', { name: 'Live' }).click();
    return question;
  };
  const heading = (page: Page, name: string) => page.getByRole('heading', { name });

  const ivo = await open(`Ivo${run}`);
  const question = await ask(ivo);
  await shots(ivo, 'live-choice', question.getByRole('button', { name: 'Cancel' }));
  await question.getByRole('button', { name: 'Search' }).click();
  await expect(heading(ivo, 'Looking for an opponent')).toBeVisible();
  await shots(ivo, 'live-searching', ivo.getByRole('button', { name: 'Cancel' }));

  const jet = await open(`Jet${run}`);
  await (await ask(jet)).getByRole('button', { name: 'Search' }).click();
  await expect(heading(ivo, `You play Jet${run}`)).toBeVisible();
  await ivo.screenshot({ path: testInfo.outputPath('live-match-390.png') });
  await ivo.setViewportSize({ width: 1440, height: 900 });
  await ivo.screenshot({ path: testInfo.outputPath('live-match-1440.png') });
  await ivo.setViewportSize({ width: 390, height: 844 });
  for (const page of [ivo, jet]) {
    await expect(heading(page, 'Express · Hand 1')).toBeVisible();
  }
  expect(ivo.url()).toBe(jet.url());
  await resign(jet);
  await expect(heading(ivo, 'You win!')).toBeVisible();

  const kim = await open(`Kim${run}`);
  await (await ask(kim)).getByRole('button', { name: 'Search' }).click();
  await expect(heading(kim, 'Nobody is searching right now. You play Milo, the bot.')).toBeVisible({
    timeout: 70_000,
  });
  await kim.screenshot({ path: testInfo.outputPath('live-bot-390.png') });
  await kim.setViewportSize({ width: 1440, height: 900 });
  await kim.screenshot({ path: testInfo.outputPath('live-bot-1440.png') });
  await expect(heading(kim, 'Express · Hand 1')).toBeVisible();
  await resign(kim);
});

test('three players make a group, play, one leaves and the game goes on', async ({
  context,
}, testInfo) => {
  // New names each run: below the limit of open games.
  const run = Date.now() % 1_000_000;
  const open = async (name: string) => {
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate((player) => sessionStorage.setItem('milestones.dev', player), name);
    await page.reload();
    return page;
  };
  const host = `Gia${run}`;
  const ana = await open(host);
  await ana.getByRole('button', { name: /^Milestones · Express/ }).click();
  await ana.getByRole('button', { name: 'Play with friends' }).click();
  await ana.getByRole('button', { name: 'Live' }).click();
  await ana.getByRole('combobox', { name: 'Players by link' }).selectOption('3');
  await ana.getByRole('button', { name: 'Share a link' }).click();
  await expect(ana.getByRole('heading', { name: 'Waiting room' })).toBeVisible();

  const ben = await open(`Hal${run}`);
  await ben.goto(ana.url());
  await expect(ben.getByText(`${host} starts the game`)).toBeVisible();
  await expect(ana.getByText(`Hal${run}`)).toBeVisible();
  await ben.screenshot({ path: testInfo.outputPath('room-guest.png') });
  await ana.screenshot({ path: testInfo.outputPath('room-host.png') });
  const cas = await open(`Ivo${run}`);
  await cas.goto(ana.url());

  // The last seat starts the game by itself.
  const pages = [ana, ben, cas];
  for (const page of pages) {
    await expect(page.getByRole('heading', { name: 'Express · Hand 1' })).toBeVisible();
    await expect(hand(page)).toHaveCount(5);
  }

  const onTurn = async (players: Page[]) => {
    await expect
      .poll(async () => {
        const enabled = await Promise.all(players.map((page) => drawPile(page).isEnabled()));
        return enabled.filter(Boolean).length;
      })
      .toBe(1);
    for (const page of players) {
      if (await drawPile(page).isEnabled()) return page;
    }
    throw new Error('nobody is on turn');
  };
  const playTurn = async (players: Page[]) => {
    const page = await onTurn(players);
    await drawPile(page).click();
    await expect(hand(page)).toHaveCount(6);
    // Not a block, which would ask who loses a turn.
    const card = hand(page).and(page.locator(':not([aria-label^="block"])')).first();
    const label = await cardName(card);
    await card.click({ position: { x: 8, y: 20 } });
    await page.getByRole('button', { name: `Discard ${label}`, exact: true }).click();
    await expect(drawPile(page)).toBeDisabled();
  };
  for (let turn = 0; turn < 3; turn += 1) {
    await playTurn(pages);
  }

  await resign(cas);
  for (let turn = 0; turn < 3; turn += 1) {
    await playTurn([ana, ben]);
  }

  // Leave no game open.
  await resign(ben);
  await expect(ana.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(ana.getByRole('button', { name: 'Play again' })).toBeVisible();
});
