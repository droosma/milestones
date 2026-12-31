import { type Page, expect, test } from '@playwright/test';

const LONGEST_NAME = 'W'.repeat(20);

const row = (page: Page) =>
  page.getByRole('region', { name: 'Draw and discard piles' }).evaluate(async (piles) => {
    await document.fonts.ready;
    const box = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const [draw, discard] = [...piles.querySelectorAll('button')].map(box);
    const timer = box(piles.querySelector('[data-anchor="turn"]')!);
    const outer = box(piles);
    return {
      boxes: { timer, draw: draw!, discard: discard! },
      offCentre: timer.x + timer.width / 2 - (outer.x + outer.width / 2),
      marks: [...piles.querySelectorAll('[data-draw-mark]')].map((mark) => {
        const column = mark.parentElement!.getBoundingClientRect();
        const inside = [...mark.children].every((part) => {
          const { left, right } = part.getBoundingClientRect();
          return left >= column.left - 0.5 && right <= column.right + 0.5;
        });
        const verb = mark.children[1];
        return { inside, verbCut: verb !== undefined && verb.scrollWidth > verb.clientWidth };
      }),
      scrollsSideways: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

const setText = (page: Page, selector: string, text: string) =>
  page.evaluate(
    ([target, value]) => {
      document.querySelector(target!)!.textContent = value!;
    },
    [selector, text],
  );

for (const [width, height] of [
  [360, 640],
  [390, 844],
  [1366, 768],
] as const) {
  for (const [game, plain] of [
    ['express', 'express'],
    ['flip', 'flip-wild'],
    ['group-6', 'group-6'],
  ] as const) {
    test(`the timer and both piles of ${game} stand still at ${width} x ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
      await page.goto(`/#/table?scene=${plain}`);
      await expect(page.getByRole('button', { name: /^Draw pile/ })).toBeVisible();
      const first = await row(page);
      expect(Math.abs(first.offCentre)).toBeLessThanOrEqual(0.5);
      expect(first.boxes.draw.y).toBe(first.boxes.discard.y);

      const expectUnmoved = async () => {
        const next = await row(page);
        expect(next.boxes).toEqual(first.boxes);
        expect(next.marks).toEqual([
          { inside: true, verbCut: false },
          { inside: true, verbCut: false },
        ]);
        expect(next.scrollsSideways).toBe(false);
      };
      const count = '[aria-label="Draw and discard piles"] button + span > span';
      for (const source of ['pile', 'discard']) {
        await page.goto(`/#/table?scene=${game}-drew-${source}`);
        const name = `[data-draw-mark="${source}"] > :first-child`;
        await expect(page.locator(name)).toBeVisible();
        await page.screenshot({ path: test.info().outputPath(`drew-${source}.png`) });
        for (const text of ['Bo', LONGEST_NAME]) {
          await setText(page, name, text);
          await expectUnmoved();
        }
        for (const cards of ['7', '108']) {
          await setText(page, count, cards);
          await expectUnmoved();
        }
      }
    });
  }
}

for (const [width, height] of [
  [360, 640],
  [390, 844],
  [900, 640],
  [1366, 768],
] as const) {
  for (const scenes of [
    ['express', 'express-laid-down', 'express-long-melds'],
    ['flip-wild', 'flip-laid-down', 'flip-long-melds'],
    ['group-6', 'group-6-full'],
  ]) {
    test(`${scenes[0]} keeps the row when an opponent lays down at ${width} x ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
      const boxes = [];
      for (const scene of scenes) {
        await page.goto(`/#/table?scene=${scene}`);
        const laidDown = page.locator('[data-zone="melds"]:not([data-owner="0"]) [data-card]');
        if (scene !== scenes[0]) await expect(laidDown.first()).toBeAttached();
        await expect(page.getByRole('button', { name: /^Draw pile/ })).toBeVisible();
        boxes.push((await row(page)).boxes);
        await page.screenshot({ path: test.info().outputPath(`${scene}.png`) });
      }
      for (const next of boxes.slice(1)) {
        expect(next).toEqual(boxes[0]);
      }
    });
  }
}

test('a skipped turn and a refused move keep their room at 360 x 640', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
  await page.goto('/#/table?scene=express');
  const line = page.getByRole('status').filter({ hasText: 'Draw a card' });
  await expect(line).toBeVisible();
  const before = { row: (await row(page)).boxes, line: await line.boundingBox() };
  await setText(page, '[role="status"] > span', `Your turn is skipped. ${LONGEST_NAME} is playing`);
  const status = page.getByRole('status').filter({ hasText: 'Your turn is skipped' });
  expect((await row(page)).boxes).toEqual(before.row);
  expect(await status.boundingBox()).toEqual(before.line);

  await page.goto('/#/table?scene=express-move-error');
  const error = page.getByText(/^That card cannot be taken/).last();
  await expect(error).toBeVisible();
  const fits = await error.evaluate((text) => {
    const range = document.createRange();
    range.selectNodeContents(text);
    const inner = range.getBoundingClientRect();
    const outer = text.parentElement!.getBoundingClientRect();
    return inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;
  });
  expect(fits).toBe(true);
  expect((await row(page)).boxes).toEqual(before.row);
  await page.screenshot({ path: test.info().outputPath('refused.png') });
});

test.describe('an invite during a game', () => {
  test.use({ serviceWorkers: 'block' });

  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [1366, 768],
  ] as const) {
    test(`an invite does not move the row at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      let invited = false;
      await page.route('**/api/me/games*', async (route) => {
        const invite = {
          gameId: 'layout-invite',
          mode: 'express',
          opponent: LONGEST_NAME,
          endsAt: Date.now() + 60_000,
          pace: 'live',
        };
        await route.fulfill({
          json: {
            open: [],
            finished: [],
            rematches: [],
            friendRequests: [],
            invites: invited ? [invite] : [],
            searches: [],
          },
        });
      });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await page.getByRole('radio', { name: /^Express/ }).click();
      await page.getByRole('button', { name: 'Play the bot' }).click();
      await page.getByRole('dialog').getByRole('button', { name: /^Easy/ }).click();
      await expect(page.getByRole('button', { name: /^Draw pile/ })).toBeVisible();
      const before = (await row(page)).boxes;

      invited = true;
      await expect(page.getByText(`${LONGEST_NAME} invites you`)).toBeVisible({ timeout: 15_000 });
      const after = (await row(page)).boxes;
      for (const part of ['timer', 'draw', 'discard'] as const) {
        for (const side of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(after[part][side] - before[part][side])).toBeLessThan(0.1);
        }
      }
      await page.screenshot({ path: test.info().outputPath('invited.png') });

      await page.getByRole('button', { name: 'Game menu' }).click();
      await page.getByRole('button', { name: 'Resign' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
    });
  }
});

for (const [width, height] of [
  [360, 640],
  [390, 844],
  [1366, 768],
] as const) {
  for (const [plain, away] of [
    ['express-laid-down', 'express-away'],
    ['flip-laid-down', 'flip-away'],
    ['group-6-full', 'group-6-away'],
    ['group-flip-6-full', 'group-flip-6-away'],
  ] as const) {
    test(`a banner keeps room for ${away} at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
      await page.goto(`/#/table?scene=${plain}`);
      await expect(page.getByRole('button', { name: /^Draw pile/ })).toBeVisible();
      const before = (await row(page)).boxes;
      await page.goto(`/#/table?scene=${away}`);
      const banner = page.getByRole('status').filter({ hasText: 'disconnected' });
      await expect(banner).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`${away}.png`) });
      expect((await row(page)).boxes).toEqual(before);
      const room = await page.locator('[data-above]').evaluate((above) => {
        const outer = above.getBoundingClientRect();
        const header = above.querySelector('header')!.getBoundingClientRect();
        const card = above.querySelector('[data-zone="melds"] [data-card]');
        let visible = 0;
        if (card !== null) {
          card.scrollIntoView({ block: 'nearest' });
          const box = card.getBoundingClientRect();
          let top = Math.max(box.top, outer.top);
          let bottom = Math.min(box.bottom, outer.bottom);
          for (let part = card.parentElement; part !== above; part = part!.parentElement) {
            if (getComputedStyle(part!).overflowY === 'visible') continue;
            const clip = part!.getBoundingClientRect();
            top = Math.max(top, clip.top);
            bottom = Math.min(bottom, clip.bottom);
          }
          visible = (bottom - top) / box.height;
        }
        const notice = [...above.querySelectorAll('[role="status"]')]
          .find((status) => status.textContent!.endsWith('disconnected'))!
          .getBoundingClientRect();
        const menu = above.querySelector('[aria-label="Game menu"]')!.getBoundingClientRect();
        const last = above.lastElementChild!.getBoundingClientRect();
        return {
          card: card !== null,
          visible,
          overflow: last.bottom - outer.bottom,
          headerCut: outer.top - header.top,
          coversMenu: notice.right > menu.left + 0.5,
        };
      });
      expect(room.overflow).toBeLessThanOrEqual(0.5);
      expect(room.headerCut).toBeLessThanOrEqual(0.5);
      expect(room.coversMenu).toBe(false);
      if (room.card) expect(room.visible).toBeGreaterThan(0.95);
    });
  }
}
