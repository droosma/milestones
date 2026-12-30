import { expect, test } from '@playwright/test';

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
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
    });
  }
}
