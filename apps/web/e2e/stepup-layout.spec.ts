import { expect, test } from '@playwright/test';

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
  [1024, 640],
  [1366, 640],
  [1366, 768],
] as const) {
  for (const scene of ['six', 'sixheld', 'sixwaiting']) {
    test(`nothing overlaps in the Step-up scene ${scene} at ${width} x ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
      await page.goto(`/#/stepup?scene=${scene}`);
      const end = page.getByRole('button', { name: 'End turn' });
      await expect(end).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('group', { name: 'Your hand' })).toBeInViewport({ ratio: 1 });
      const overlaps = await end.evaluate((button) => {
        const rows = [...button.parentElement!.parentElement!.children].map((row) => {
          const boxes = [...row.querySelectorAll('button, [role=img]'), row]
            .map((part) => part.getBoundingClientRect())
            .filter((box) => box.height > 0);
          return {
            top: Math.min(...boxes.map((box) => box.top)),
            bottom: Math.max(...boxes.map((box) => box.bottom)),
            wide: boxes.some((box) => box.left < 0 || box.right > window.innerWidth + 0.5),
          };
        });
        const shown = rows.filter((row) => Number.isFinite(row.top));
        return shown.flatMap((row, index) => {
          const next = shown[index + 1];
          return [
            ...(row.wide ? [`row ${index} is too wide`] : []),
            ...(next !== undefined && row.bottom > next.top + 0.5
              ? [`row ${index} over the next by ${row.bottom - next.top}`]
              : []),
          ];
        });
      });
      expect(overlaps).toEqual([]);
      const scrolls = await end.evaluate((button) => {
        const screen = button.parentElement!.parentElement!;
        return screen.scrollHeight - screen.clientHeight;
      });
      expect(scrolls).toBeLessThanOrEqual(0);
    });
  }
}

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [1366, 768],
] as const) {
  test(`the other players of Step-up stay readable at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as Ana' }).click();
    await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
    await page.goto('/#/stepup?scene=six');
    const players = page.getByRole('list', { name: 'Other players' });
    await expect(players.getByRole('listitem')).toHaveCount(5);
    const faults = await players.evaluate(async (list) => {
      await document.fonts.ready;
      return [...list.querySelectorAll('button')].flatMap((button, index) => {
        const top = button.querySelector('[data-spot^="seat-own-"]')!;
        const card = top.firstElementChild!;
        const count = top.nextElementSibling!.firstElementChild!;
        const line = document.createRange();
        line.selectNodeContents(count);
        const outer = button.getBoundingClientRect();
        const wide = [card, count].some((part) => {
          const box = part.getBoundingClientRect();
          return box.left < outer.left || box.right > outer.right;
        });
        return [
          ...(line.getClientRects().length === 1 ? [] : [`count ${index} breaks`]),
          ...(card.scrollWidth <= card.clientWidth && card.scrollHeight <= card.clientHeight
            ? []
            : [`card ${index} is too small for its number`]),
          ...(wide ? [`player ${index} is too wide`] : []),
        ];
      });
    });
    expect(faults).toEqual([]);
    const scrolls = await players.evaluate((list) => {
      const screen = list.parentElement!;
      return screen.scrollHeight - screen.clientHeight;
    });
    expect(scrolls).toBeLessThanOrEqual(0);
  });
}
