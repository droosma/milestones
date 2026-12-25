// The strength of the levels, measured in simulated games with fixed seeds:
// `npm run bot:strength`. It prints the table of docs/engine.md and fails when
// a level wins less than its limit. It takes many minutes.

import process from 'node:process';

import { winRate } from '../packages/engine/src/bot/strength.js';

const GAMES = 400;
const MODES = ['standard', 'express', 'flip'] as const;
/** The stronger level, the weaker one and the share it must win at least. */
const MATCHUPS = [
  ['normal', 'easy', 0.65],
  ['hard', 'normal', 0.55],
] as const;

const name = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const misses: string[] = [];

for (const race of [false, true]) {
  process.stdout.write(race ? '\nIn races:\n\n' : '');
  process.stdout.write('| Mode     | Normal against Easy | Hard against Normal |\n');
  process.stdout.write('| -------- | ------------------- | ------------------- |\n');
  for (const mode of MODES) {
    const cells = MATCHUPS.map(([strong, weak, limit]) => {
      const rate = winRate(mode, strong, weak, GAMES, { race });
      const share = `${(rate * 100).toFixed(1)}%`;
      if (rate < limit) {
        misses.push(
          `${mode}${race ? ' race' : ''}: ${strong} wins ${share} against ${weak}, below ${limit * 100}%`,
        );
      }
      return share.padEnd(19);
    });
    process.stdout.write(`| ${name(mode).padEnd(8)} | ${cells.join(' | ')} |\n`);
  }
}

if (misses.length > 0) {
  process.stderr.write(`\n${misses.join('\n')}\n`);
  process.exitCode = 1;
}
