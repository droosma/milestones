// The plain reference "like <name>" beside our own names, and the places that
// do not have it.

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import { DozenHelp, DozenRulesScreen } from './dozen/DozenRules';
import { HomeScreen } from './HomeScreen';
import { InvitedScreen } from './InvitedScreen';
import { InviteSheet } from './InviteSheet';
import { PileHelp, PileRulesScreen } from './pileup/PileRules';
import { ResultScreen } from './ResultScreen';
import { MilestoneHelp, MilestoneRulesScreen } from './rules/MilestoneRules';
import { StepupHelp, StepupRulesScreen } from './stepup/StepupRules';
import { press, show } from './test-home';

const NOTE =
  'Phase 10, UNO, Skyjo and Skip-Bo are names of their owners. Milestones is an independent app and is not connected to them.';
const ANY_REFERENCE = /like (Phase 10|UNO|Skyjo|Skip-Bo)/;
const CARDS = [
  'Milestones, like Phase 10',
  'Pile-up, like UNO',
  'Blind Dozen, like Skyjo',
  'Step-up, like Skip-Bo',
];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

const card = (start: string) =>
  screen.getByRole('button', { name: (name) => name.startsWith(start) });

describe('the card of each game', () => {
  it('says which game it is like on Home', async () => {
    await show(<HomeScreen />);

    for (const start of CARDS) expect(card(start)).toBeDefined();
  });

  it('says which game it is like in the invite sheet', async () => {
    await show(<InviteSheet friend={{ id: 'f0', name: 'Ben' }} onClose={() => {}} />);

    for (const start of CARDS) expect(card(start)).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: /^Invite Ben/ }).textContent).not.toMatch(
      ANY_REFERENCE,
    );
  });
});

describe('How to play', () => {
  it.each([
    ['Milestones', 'like Phase 10', <MilestoneRulesScreen mode="express" />],
    ['Pile-up', 'like UNO', <PileRulesScreen />],
    ['Blind Dozen', 'like Skyjo', <DozenRulesScreen />],
    ['Step-up', 'like Skip-Bo', <StepupRulesScreen />],
  ])('has the reference and the note on the page of %s', async (name, like, page) => {
    await show(page);

    const title = screen.getByRole('heading', { level: 1, name });
    expect(title.nextElementSibling?.textContent).toBe(like);
    expect(screen.getByText(NOTE)).toBeDefined();
  });

  it.each([
    ['Milestones', 'like Phase 10', <MilestoneHelp mode="flip" itemClass="" />],
    ['Pile-up', 'like UNO', <PileHelp passOn noteClass="" itemClass="" />],
    ['Blind Dozen', 'like Skyjo', <DozenHelp itemClass="" />],
    ['Step-up', 'like Skip-Bo', <StepupHelp itemClass="" />],
  ])('has the reference and the note in the sheet of %s', async (name, like, help) => {
    await show(help);
    await press('How to play');

    const sheet = within(screen.getByRole('dialog', { name: `How to play ${name}` }));
    expect(sheet.getByText(like).parentElement?.textContent).toBe(`${name} ${like}`);
    expect(sheet.getByText(NOTE)).toBeDefined();
  });
});

describe('the screen of an invite link', () => {
  it.each([
    ['express', 'like Phase 10'],
    ['flip', 'like Phase 10'],
    ['pileup', 'like UNO'],
    ['dozen', 'like Skyjo'],
    ['stepup', 'like Skip-Bo'],
  ] as const)('says below the name of %s which game it is like', async (mode, like) => {
    await show(<InvitedScreen gameId="g1" words={{ mode }} />);

    expect(screen.getByText(like)).toBeDefined();
  });

  it('has no reference when the link names no game', async () => {
    await show(<InvitedScreen gameId="g1" words={{ race: true }} />);

    expect(document.body.textContent).not.toMatch(ANY_REFERENCE);
  });
});

describe('the places without the reference', () => {
  it('has none on the table', async () => {
    vi.useRealTimers();
    history.replaceState(null, '', '/#/table?scene=standard-hand3');
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider client={createFakeStatsClient()}>
          <App />
        </StatsProvider>
      </PlayerProvider>,
    );

    await screen.findByRole('heading', { level: 1, name: 'Standard · Hand 3' });
    expect(document.body.textContent).not.toMatch(ANY_REFERENCE);
  });

  it('has none on the result', async () => {
    await show(<ResultScreen scene="standard-win" />);

    expect(screen.getByRole('heading', { level: 1 })).toBeDefined();
    expect(document.body.textContent).not.toMatch(ANY_REFERENCE);
  });
});
