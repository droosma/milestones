// The data seam between the table screens and the game. Every screen reads
// one `GameClient`: the fake client below drives scripted scenes, and the
// real engine client replaces it later without screen changes.
//
// Rules of the seam:
// - Never mutate a view: every change produces a new `TableView` object and
//   notifies the subscribers.
// - Calls in the wrong step are ignored; they never throw.

import {
  type Card,
  type CardId,
  type Face,
  type LaidMeld,
  type MeldError,
  type MeldGroup,
  type MeldRequirement,
  type ProfileId,
  type Result,
  type Side,
  err,
  faceOf,
  formMeld,
  getProfile,
  ok,
  planMilestone,
} from '@milestones/engine';
import { createContext, type Context, useCallback, useContext, useSyncExternalStore } from 'react';

import { SCENES } from './scenes';

/** The turn steps the screens see. */
export type Step = 'draw' | 'play' | 'done';

/** How close the hand is to one requirement of the milestone: the cards the
 *  engine's hand planner places in it. */
export type MilestoneGroupProgress = {
  /** The requirement the group is about, so a screen can word it. */
  requirement: MeldRequirement;
  /** Cards of the hand the plan places in the requirement, at most the
   *  requirement's size. */
  have: number;
};

/** The progress of the milestone in hand, as the engine's hand planner
 *  (`planMilestone`) reports it for the hand. The screens never work the
 *  fitting rules out themselves: the planner is the one place that knows which
 *  cards satisfy which requirement. */
export type MilestoneProgress = {
  /** The 1-based milestone number in progress. */
  milestone: number;
  /** The milestones the profile holds. */
  total: number;
  /** The milestone label, e.g. "1 set of 4 + 1 run of 4". */
  label: string;
  /** One entry per requirement, in order. */
  groups: MilestoneGroupProgress[];
  /** The cards still missing across the groups. */
  away: number;
};

/** The local player as a scene writes it: what the client starts from. */
export type YouSeat = {
  name: string;
  points: number; // penalty points so far
  milestone: number; // 1-based number of the milestone in progress
  hand: Card[];
  melds: LaidMeld[];
  laidDown: boolean; // laid down this hand
};

/** The local player, as the screens see it: the seat plus the milestone
 *  progress the client derives from the hand on every view. */
export type YouView = YouSeat & {
  progress: MilestoneProgress;
};

/** The opponent, as the screens see it. The hand stays hidden: only the
 *  count is shown. */
export type OpponentView = {
  name: string;
  /** The avatar colour of the opponent, served like `PlayerSummary.avatarColor`:
   *  the accounts goal serves it with the real player data later; the fake
   *  scenes serve the design value of docs/design/Main.dc.html. */
  avatarColor: string;
  /** The opponent's rating, shown next to the name in the opponent strip. */
  rating: number;
  points: number;
  milestone: number;
  handCount: number;
  melds: LaidMeld[];
  laidDown: boolean;
  /** Flip: the other side of the opponent's hand (DESIGN.md 5, Proposed).
   *  Empty in every other mode. */
  otherSide: Card[];
};

/** One row of the result screen's player summary: the avatar with the
 *  initials, the milestone count and the total penalty points. The initials
 *  and the avatar colour belong to the Accounts and stats goal (DESIGN.md
 *  sections 9 and 13), which serves them with the real accounts later; the
 *  fake client serves the sample values of the design for now. */
export type PlayerSummary = {
  name: string;
  /** The initials the avatar shows, e.g. "AR". */
  initials: string;
  /** The avatar's background colour, e.g. "#1F4A47". */
  avatarColor: string;
  /** The milestones completed of the mode's total, e.g. 10 of 10. */
  milestonesDone: number;
  /** The total penalty points carried at the end of the game. */
  points: number;
};

/** One KPI tile: a label and its formatted value, e.g. "Avg turn" / "6.2 s".
 *  KPIs derive from the game record (DESIGN.md section 9) and belong to the
 *  Accounts and stats goal, which computes them from the real games later;
 *  the fake client serves the sample values of the design for now. */
export type KpiTile = { label: string; value: string };

/** The fair shuffle proof: the server shuffles with a revealed seed
 *  (DESIGN.md section 10, Proposed) and verifies it after the game. It lives
 *  server-side; the fake client serves a sample seed until the server
 *  exists. */
export type FairShuffle = {
  /** True when the server verified the shuffle of this game. */
  verified: boolean;
  /** The revealed shuffle seed, e.g. "7f3a9c2e1b". */
  seed: string;
};

/** The end state of a finished game, read by the result screen. */
export type GameResult = {
  winner: 'you' | 'opponent';
  /** One record per hand, in play order: the penalty points you and your
   *  opponent carry for that hand. */
  hands: { you: number; opponent: number }[];
  /** The length of the game in minutes. */
  minutes: number;
  /** One row per player for the summary card, you first. The avatars belong
   *  to the Accounts and stats goal (see `PlayerSummary`). */
  players: PlayerSummary[];
  /** The rating before the game. Rating history belongs to the Accounts and
   *  stats goal (DESIGN.md section 9), which serves it with the real games
   *  later; the fake client serves the sample values of the design for now. */
  ratingBefore: number;
  /** The rating after the game, served like `ratingBefore`. */
  ratingAfter: number;
  /** The rating points the game added to your rating; negative when it took
   *  them away. */
  ratingChange: number;
  /** The KPI tiles the result shows. They derive from the game record and
   *  belong to the Accounts and stats goal (DESIGN.md section 9), which
   *  computes them from the real games later. */
  kpis: KpiTile[];
  /** The fair shuffle proof; the server serves it later (DESIGN.md
   *  section 10, Proposed). */
  fairShuffle: FairShuffle;
};

/** Everything one table screen renders. Never mutated: every change to the
 *  game produces a new object of this shape. */
export type TableView = {
  mode: ProfileId;
  handNumber: number;
  step: Step;
  secondsLeft: number;
  secondsTotal: number;
  side: Side; // Flip: the side in play
  you: YouView;
  opponent: OpponentView;
  drawCount: number;
  /** Flip: the other side of the draw pile's top card, the face the table
   *  shows under "other side shown" (DESIGN.md 5, Proposed). Null in every
   *  other mode. Only the face travels: the pile's ids and order stay
   *  hidden, as in the engine's PlayerView. */
  drawTopOtherSide: Face | null;
  discardTop: Card | null;
  discardCount: number;
  drawnCardId: CardId | null; // the card drawn this turn
  lastEvent: string | null; // e.g. "Mira flipped it"
};

/** One scripted scene: everything the fake client needs to start a table.
 *  Scenes are built from real engine cards (see scenes.ts). */
export type SceneData = {
  mode: ProfileId;
  handNumber: number;
  step: Step;
  secondsLeft: number;
  secondsTotal: number;
  side: Side;
  you: YouSeat;
  opponent: OpponentView;
  /** Cards left in the draw pile. */
  drawCount: number;
  /** Flip: the other side of the draw pile's top card, or null in every
   *  other mode (see TableView.drawTopOtherSide). */
  drawTopOtherSide: Face | null;
  /** The next cards a draw from the pile takes, in draw order; the first
   *  element is the next card drawn. */
  scriptedDraws: Card[];
  /** The discard pile, top = last element. */
  discardPile: Card[];
  drawnCardId: CardId | null;
  lastEvent: string | null;
  /** The end state of the scene, or null while the game runs. */
  result: GameResult | null;
  /** The scripted placement of hand cards into the milestone's requirement
   *  groups, one list of card ids per requirement in order: the fake's
   *  stand-in for the engine's planner. Ids of cards not in the hand, a
   *  scripted draw for example, are skipped when the sheet applies it. Null
   *  when the scene has no arrangement. */
  arrangement: CardId[][] | null;
};

/** Why a lay down failed. `group` is the index of the group that failed, or
 *  -1 when the whole call was refused before any group was checked. */
export type LayDownError = {
  group: number;
  error:
    | MeldError
    | 'wrong-step'
    | 'already-laid-down'
    | 'unknown-card'
    | 'unknown-milestone'
    | 'wrong-group-count'
    | 'too-many-groups';
};

/** The one interface every table screen reads. */
export type GameClient = {
  /** The current view: the same object until the next change. */
  view(): TableView;
  /** Registers a listener for the next change; returns the removal. */
  subscribe(listener: () => void): () => void;
  /** Draws one card, only in step 'draw'; ignored otherwise. 'pile' takes the
   *  next scripted card into the hand; 'discard' takes the discard top. */
  draw(source: 'pile' | 'discard'): void;
  /** Discards a card from the hand onto the discard top, only in step 'play'
   *  and when the card is in the hand; ignored otherwise. */
  discard(cardId: CardId): void;
  /** Lays down the milestone: one group per requirement, each checked with
   *  formMeld. Only in step 'play' and before laidDown; refused otherwise. */
  layDown(groups: readonly MeldGroup[]): Result<void, LayDownError>;
  /** The scripted arrangement of the scene, or null: the stand-in for the
   *  engine's planner that the lay-down sheet's Auto-arrange fills from. */
  arrangement(): CardId[][] | null;
  /** The end state of the game, or null while the game runs. */
  result(): GameResult | null;
};

/** Builds the fake client for a scene. Unknown scene ids throw. */
export function createFakeGameClient(sceneId: string): GameClient {
  const sceneFactory = SCENES[sceneId];
  if (sceneFactory === undefined) {
    throw new Error('unknown scene');
  }
  return fakeClient(sceneFactory());
}

/** The client's private state. It never escapes: the screens only see the
 *  views `render` builds from it. */
type FakeState = {
  mode: ProfileId;
  handNumber: number;
  step: Step;
  secondsLeft: number;
  secondsTotal: number;
  side: Side;
  you: YouSeat;
  opponent: OpponentView;
  drawCount: number;
  drawTopOtherSide: Face | null;
  scriptedDraws: Card[];
  discardPile: Card[];
  drawnCardId: CardId | null;
  lastEvent: string | null;
  result: GameResult | null;
  arrangement: CardId[][] | null;
};

function fakeClient(scene: SceneData): GameClient {
  const state: FakeState = {
    mode: scene.mode,
    handNumber: scene.handNumber,
    step: scene.step,
    secondsLeft: scene.secondsLeft,
    secondsTotal: scene.secondsTotal,
    side: scene.side,
    you: { ...scene.you, hand: [...scene.you.hand], melds: [...scene.you.melds] },
    opponent: {
      ...scene.opponent,
      melds: [...scene.opponent.melds],
      otherSide: [...scene.opponent.otherSide],
    },
    drawCount: scene.drawCount,
    drawTopOtherSide: scene.drawTopOtherSide,
    scriptedDraws: [...scene.scriptedDraws],
    discardPile: [...scene.discardPile],
    drawnCardId: scene.drawnCardId,
    lastEvent: scene.lastEvent,
    result: scene.result,
    arrangement: scene.arrangement,
  };

  let view = render(state);
  const listeners = new Set<() => void>();

  const notify = (): void => {
    view = render(state);
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    view: () => view,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    draw(source) {
      if (state.step !== 'draw') {
        return; // ignored: not the draw step
      }
      if (source === 'pile') {
        const card = state.scriptedDraws[0];
        if (card === undefined || state.drawCount <= 0) {
          return; // ignored: nothing left to draw
        }
        state.scriptedDraws = state.scriptedDraws.slice(1);
        state.drawCount -= 1;
        state.you = { ...state.you, hand: [...state.you.hand, card] };
        state.drawnCardId = card.id;
      } else {
        const top = state.discardPile[state.discardPile.length - 1];
        if (top === undefined) {
          return; // ignored: the discard pile is empty
        }
        state.discardPile = state.discardPile.slice(0, -1);
        state.you = { ...state.you, hand: [...state.you.hand, top] };
        state.drawnCardId = top.id;
      }
      state.step = 'play';
      notify();
    },

    discard(cardId) {
      if (state.step !== 'play') {
        return; // ignored: not the play step
      }
      const index = state.you.hand.findIndex((card) => card.id === cardId);
      if (index === -1) {
        return; // ignored: the card is not in the hand
      }
      const card = state.you.hand[index]!;
      state.you = {
        ...state.you,
        hand: state.you.hand.filter((_, i) => i !== index),
      };
      state.discardPile = [...state.discardPile, card];
      state.step = 'done';
      state.drawnCardId = null;
      notify();
    },

    layDown(groups) {
      if (state.step !== 'play') {
        return err({ group: -1, error: 'wrong-step' });
      }
      if (state.you.laidDown) {
        return err({ group: -1, error: 'already-laid-down' });
      }
      const milestone = getProfile(state.mode).milestones[state.you.milestone - 1];
      if (milestone === undefined) {
        return err({ group: -1, error: 'unknown-milestone' });
      }
      // One group per requirement: a call with fewer or more groups than the
      // milestone asks for never forms the milestone, so refuse it up front.
      if (groups.length !== milestone.requirements.length) {
        return err({ group: -1, error: 'wrong-group-count' });
      }

      // Check every group first; only change anything when all of them form.
      const laid: LaidMeld[] = [];
      const removedIds = new Set<CardId>();
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i]!;
        const requirement = milestone.requirements[i];
        if (requirement === undefined) {
          return err({ group: i, error: 'too-many-groups' });
        }
        const cards: Card[] = [];
        for (const cardId of group.cardIds) {
          if (removedIds.has(cardId)) {
            return err({ group: i, error: 'unknown-card' });
          }
          const card = state.you.hand.find((candidate) => candidate.id === cardId);
          if (card === undefined) {
            return err({ group: i, error: 'unknown-card' });
          }
          cards.push(card);
          removedIds.add(cardId);
        }
        const meld = formMeld(
          requirement,
          cards,
          state.side,
          group.runStart === undefined ? undefined : { runStart: group.runStart },
        );
        if (!meld.ok) {
          return err({ group: i, error: meld.error });
        }
        laid.push(meld.value);
      }

      state.you = {
        ...state.you,
        hand: state.you.hand.filter((card) => !removedIds.has(card.id)),
        melds: laid,
        laidDown: true,
      };
      notify();
      return ok(undefined);
    },

    arrangement: () =>
      state.arrangement === null ? null : state.arrangement.map((ids) => [...ids]),

    result: () => state.result,
  };
}

/** The progress of the milestone in hand, from the engine's hand planner: the
 *  planner assigns the hand's cards across the requirements so no card counts
 *  toward more than one group, and reports how many cards are still away. The
 *  hand is seen from the side in play, the way the planner takes it. A profile
 *  with no milestone of that number reports no groups. */
function milestoneProgress(state: FakeState): MilestoneProgress {
  const { milestones } = getProfile(state.mode);
  const milestone = milestones[state.you.milestone - 1];
  const base = { milestone: state.you.milestone, total: milestones.length };
  if (milestone === undefined) {
    return { ...base, label: '', groups: [], away: 0 };
  }
  const hand = state.you.hand.map((card) => ({ id: card.id, face: faceOf(card, state.side) }));
  const plan = planMilestone(hand, milestone);
  return {
    ...base,
    label: milestone.label,
    groups: milestone.requirements.map((requirement, index) => ({
      requirement,
      have: plan.placed[index] ?? 0,
    })),
    away: plan.missing,
  };
}

/** Builds a fresh view object from the state. The views the screens hold are
 *  never mutated; every change replaces the whole object. */
function render(state: FakeState): TableView {
  return {
    mode: state.mode,
    handNumber: state.handNumber,
    step: state.step,
    secondsLeft: state.secondsLeft,
    secondsTotal: state.secondsTotal,
    side: state.side,
    you: {
      ...state.you,
      hand: [...state.you.hand],
      melds: [...state.you.melds],
      progress: milestoneProgress(state),
    },
    opponent: {
      ...state.opponent,
      melds: [...state.opponent.melds],
      otherSide: [...state.opponent.otherSide],
    },
    drawCount: state.drawCount,
    drawTopOtherSide: state.drawTopOtherSide,
    discardTop:
      state.discardPile.length > 0 ? state.discardPile[state.discardPile.length - 1]! : null,
    discardCount: state.discardPile.length,
    drawnCardId: state.drawnCardId,
    lastEvent: state.lastEvent,
  };
}

/** The client of the game being played; null outside a game. */
export const GameContext: Context<GameClient | null> = createContext<GameClient | null>(null);

/** The current table view. Subscribes to the client in `GameContext` and
 *  re-renders on every change. Throws outside a provider with a client. */
export function useGameView(): TableView {
  const client = useContext(GameContext);
  const subscribe = useCallback(
    (onStoreChange: () => void) => client?.subscribe(onStoreChange) ?? (() => {}),
    [client],
  );
  const getSnapshot = useCallback(() => client?.view() ?? null, [client]);
  const view = useSyncExternalStore(subscribe, getSnapshot);
  if (view === null) {
    throw new Error('useGameView must be used within a GameContext.Provider with a client');
  }
  return view;
}
