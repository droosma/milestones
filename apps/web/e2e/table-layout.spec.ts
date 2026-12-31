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
