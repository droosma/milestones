import { expect, test } from '@playwright/test';

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [1366, 768],
] as const) {
  for (const scene of ['six', 'sixheld', 'sixwaiting', 'sixrecap']) {
    test(`nothing overlaps in the Blind Dozen scene ${scene} at ${width} x ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.getByRole('button', { name: 'Play as Ana' }).click();
      await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
      await page.goto(`/#/dozen?scene=${scene}`);
      const own = page.getByRole('group', { name: 'Your cards' });
      await expect(own).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(/^Open: /)).toBeInViewport({ ratio: 1 });
      const overlaps = await own.evaluate((grid) => {
        const rows = [...grid.parentElement!.children]
          .map((row) => {
            const boxes = [row, ...row.querySelectorAll('*')]
              .filter((part) => !part.parentElement!.closest('p'))
              .map((part) => part.getBoundingClientRect())
              .filter((box) => box.height > 0);
            return {
              name: row.className,
              top: Math.min(...boxes.map((box) => box.top)),
              bottom: Math.max(...boxes.map((box) => box.bottom)),
            };
          })
          .filter((row) => Number.isFinite(row.top));
        return rows.flatMap((row, index) => {
          const next = rows[index + 1];
          return next !== undefined && row.bottom > next.top + 0.5
            ? [`${row.name} over ${next.name} by ${row.bottom - next.top}`]
            : [];
        });
      });
      expect(overlaps).toEqual([]);
    });
  }
}
