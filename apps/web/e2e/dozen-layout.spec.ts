import { expect, type Locator, type Page, test } from '@playwright/test';

function overlapsOf(own: Locator): Promise<string[]> {
  return own.evaluate((grid) => {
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
}

function faultsOf(sheet: Locator): Promise<string[]> {
  return sheet.evaluate((dialog) => {
    const meet = (one: DOMRect, other: DOMRect): boolean =>
      one.left < other.right - 0.5 &&
      other.left < one.right - 0.5 &&
      one.top < other.bottom - 0.5 &&
      other.top < one.bottom - 0.5;
    const clashes = (parts: Element[], what: string): string[] => {
      const boxes = parts
        .map((part) => part.getBoundingClientRect())
        .filter((box) => box.height > 0);
      return boxes.some((box, index) => boxes.slice(index + 1).some((next) => meet(box, next)))
        ? [`${what} overlap`]
        : [];
    };
    const list = dialog.querySelector('ul')!;
    const parts = [...dialog.children].flatMap((part) =>
      getComputedStyle(part).display === 'contents' ? [...part.children] : [part],
    );
    const rows = [...list.children];
    const spilled = rows.filter((row) => {
      const own = row.getBoundingClientRect();
      return [...row.querySelectorAll('*')].some((part) => {
        const box = part.getBoundingClientRect();
        return box.right > own.right + 0.5 || box.bottom > own.bottom + 0.5;
      });
    });
    return [
      ...clashes(parts, 'parts of the sheet'),
      ...clashes(rows, 'rows'),
      ...rows.flatMap((row) => clashes([...row.children], 'grid and text')),
      ...(spilled.length > 0 ? [`${spilled.length} rows spill`] : []),
      ...([dialog, list].some((box) => box.scrollWidth > box.clientWidth)
        ? ['scrolls sideways']
        : []),
    ];
  });
}

async function openScene(page: Page, scene: string, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play as Ana' }).click();
  await expect(page.getByRole('button', { name: /^Milestones/ })).toBeVisible();
  await page.goto(`/#/dozen?scene=${scene}`);
}

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [1366, 768],
] as const) {
  for (const scene of ['six', 'sixheld', 'sixwaiting', 'sixrecap']) {
    test(`nothing overlaps in the Blind Dozen scene ${scene} at ${width} x ${height}`, async ({
      page,
    }) => {
      await openScene(page, scene, width, height);
      const own = page.getByRole('group', { name: 'Your cards' });
      await expect(own).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(/^Open: /)).toBeInViewport({ ratio: 1 });
      expect(await overlapsOf(own)).toEqual([]);
    });
  }
}

for (const [width, height] of [
  [360, 640],
  [844, 390],
] as const) {
  test(`a crowded Blind Dozen table scrolls to its last row at ${width} x ${height}`, async ({
    page,
  }) => {
    await openScene(page, 'sixcrowded', width, height);
    const own = page.getByRole('group', { name: 'Your cards' });
    await expect(page.getByRole('button', { name: /^Go on without/ })).toBeVisible();
    await expect(page.getByText(/ disconnected$/)).toBeVisible();
    expect(await overlapsOf(own)).toEqual([]);
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, 2000);
    await expect(page.getByText(/^Open: /)).toBeInViewport({ ratio: 1 });
  });
}

for (const [width, height] of [
  [1366, 640],
  [1366, 768],
] as const) {
  for (const scene of ['six', 'sixheld', 'sixclosed']) {
    test(`the Blind Dozen scene ${scene} fits without scrolling at ${width} x ${height}`, async ({
      page,
    }) => {
      await openScene(page, scene, width, height);
      const own = page.getByRole('group', { name: 'Your cards' });
      await expect(own).toBeVisible();
      await expect(page.getByRole('button').last()).toBeInViewport({ ratio: 1 });
      expect(
        await own.evaluate((grid) => {
          const table = grid.parentElement!;
          return table.scrollHeight - table.clientHeight;
        }),
      ).toBe(0);
      expect(await overlapsOf(own)).toEqual([]);
    });
  }
}

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 664],
  [1366, 640],
] as const) {
  for (const scene of ['end', 'sixend']) {
    test(`the Blind Dozen hand sheet ${scene} keeps Next hand in view at ${width} x ${height}`, async ({
      page,
    }) => {
      await openScene(page, scene, width, height);
      const sheet = page.getByRole('dialog');
      await expect(sheet.getByRole('button', { name: 'Next hand' })).toBeInViewport({ ratio: 1 });
      await expect(sheet.getByText('It is your turn.')).toBeInViewport({ ratio: 1 });
      expect(await faultsOf(sheet)).toEqual([]);
      const list = sheet.getByRole('list');
      if (scene === 'end' && width === 360) {
        for (const row of await sheet.getByRole('listitem').all()) {
          await expect(row).toBeInViewport({ ratio: 1 });
        }
        expect(await list.evaluate((players) => players.scrollHeight - players.clientHeight)).toBe(
          0,
        );
      }
    });
  }
}
