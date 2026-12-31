// The data seam between the table screens and the game. Every screen reads
// one `GameClient`: the fake client below drives scripted scenes, and the
// client of `serverGame.ts` plays a game on the server.
//
// Rules of the seam:
// - Never mutate a view: every change produces a new `TableView` object and
//   notifies the subscribers.
// - Calls in the wrong step are ignored; they never throw.

import {
  type BotLevel,
  type Card,
  type CardId,
  type Face,
  type HitError,
  type LaidMeld,
  type MeldError,
  type MeldGroup,
  type MeldRequirement,
  type PlayerIndex,
  type ProfileId,
  type Result,
  type RunEnd,
  type Side,
  err,
  faceOf,
  formMeld,
  getProfile,
  hit,
  hitPair,
  ok,
  planMilestone,
  type ViewTakeBack,
  type PointPart,
} from '@milestones/engine';
import { type Context, useContext } from 'react';

import { SAMPLE_SHUFFLE, SCENES } from './scenes';
import { type SharedView, TableContext, useViewOf } from './tableContext';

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
  /** The cards of the planner's complete lay down; empty while cards miss. */
  ready: CardId[];
};

/** The local player as a scene writes it: what the client starts from. */
export type YouSeat = {
  name: string;
  points: number; // penalty points so far
  milestone: number; // 1-based number of the milestone in progress
  hand: Card[];
  melds: LaidMeld[];
  laidDown: boolean; // laid down this hand
  /** The lay down of this turn, while it can still be changed. */
  takeBack?: ViewTakeBack;
  /** Took a lay down back in this hand: no second celebration. */
  tookBack?: true;
  /** Loses the next turn (a group). */
  blocked?: true;
  /** No longer plays (a group). */
  out?: true;
  /** In a group, who blocked you, until your next turn. */
  blockedBy?: string;
  turnSkipped?: true;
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
   *  no player has a stored colour, so a game on the server uses a fixed one and
   *  the fake scenes serve the design value of docs/design/Main.dc.html. */
  avatarColor: string;
  /** The opponent is the bot: the game has no turn timer. */
  bot?: true;
  /** The level of the bot. */
  level?: BotLevel;
  /** The opponent's rating, shown next to the name in the opponent strip;
   *  null when there is none. */
  rating: number | null;
  points: number;
  milestone: number;
  handCount: number;
  melds: LaidMeld[];
  laidDown: boolean;
  /** Took a lay down back in this hand: no second celebration. */
  tookBack?: true;
  /** Loses the next turn (a group). */
  blocked?: true;
  /** No longer plays (a group). */
  out?: true;
  /** The seat of this player on the server, which names them in a request. */
  serverSeat?: PlayerIndex;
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
  /** In a group: the place, 1 for the winner; equal players share one. */
  place?: number;
  /** In a group: left before the end. */
  out?: true;
};

/** One KPI tile: a label and its formatted value, e.g. "Avg turn" / "6.2 s".
 *  KPIs derive from the game record (DESIGN.md section 9) and belong to the
 *  Accounts and stats goal, which computes them from the real games later;
 *  the fake client serves the sample values of the design for now. */
export type KpiTile = { label: string; value: string };

/** What the browser needs to check the fair shuffle (DESIGN.md section 4,
 *  Proposed). */
export type FairShuffle = {
  /** The revealed shuffle seed. */
  seed: string;
  /** The hex SHA-256 of the seed as the server sent it at the deal, or null
   *  when this browser holds none. */
  seedHash: string | null;
};

/** The only opponent, for what means a game of two. Takes any list with one
 *  entry per opponent. */
export function onlyOpponent<T>(opponents: readonly T[]): T {
  if (opponents.length !== 1) {
    throw new Error(`a duel has 1 opponent, not ${opponents.length}`);
  }
  return opponents[0]!;
}

/** The name of the player at `seat` as a sentence starts with it. Seats here
 *  count from yours: 0 is you, 1 and up the opponents in the order of play. */
export function seatName(view: Pick<SharedView, 'opponents'>, seat: number): string {
  return seat === 0 ? 'You' : firstName(view.opponents[seat - 1]?.name ?? 'Opponent');
}

/** Who plays after the one on turn: the next seat that is not out and does not
 *  lose its turn. */
export function nextToPlay(view: {
  turn: PlayerIndex;
  you: { out?: true; blocked?: true };
  opponents: readonly { out?: true; blocked?: true }[];
}): PlayerIndex {
  const seats = [view.you, ...view.opponents];
  for (let step = 1; step <= seats.length; step++) {
    const seat = (view.turn + step) % seats.length;
    if (!seats[seat]!.out && !seats[seat]!.blocked) {
      return seat as PlayerIndex;
    }
  }
  return view.turn;
}

/** The seats a Block of yours can choose. */
export function blockTargets(view: Pick<TableView, 'opponents'>): PlayerIndex[] {
  return view.opponents.flatMap((opponent, index) =>
    opponent.out || opponent.blocked ? [] : [(index + 1) as PlayerIndex],
  );
}

/** The end state of a finished game, read by the result screen. */
export type GameResult = {
  /** The seat that won, counted from yours. */
  winner: PlayerIndex;
  /** How the game ended. */
  endReason: 'completed' | 'resign' | 'timeout-forfeit' | 'abandon';
  /** Who asked for a rematch so far. */
  rematchAsked: { you: boolean; opponents: boolean[] };
  /** Set when the server just refused a rematch: why, and who cannot start or declined it. */
  rematchRefused?: {
    reason: 'too-many-games' | 'player-gone' | 'declined';
    player: PlayerIndex;
  };
  /** The game a rematch plays in, once both players asked for it; else null. */
  rematchGameId: string | null;
  /** One record per hand, in play order: the penalty points you and your
   *  opponents carry for that hand. */
  hands: { you: number; opponents: number[] }[];
  /** The length of the game in minutes. */
  minutes: number;
  /** One row per player for the summary card, you first. The avatars belong
   *  to the Accounts and stats goal (see `PlayerSummary`). */
  players: PlayerSummary[];
  /** Your rating before and after the game and the points it added, negative
   *  when it took them away; null for a game without a rating. */
  rating: { before: number; after: number; change: number } | null;
  /** The KPI tiles the result shows, from the numbers of your seat. */
  kpis: KpiTile[];
  /** True when the game was over before this client saw it in play. */
  replay?: boolean;
  /** True when the game ended while this client was not connected. */
  resumed?: boolean;
  /** The revealed seed and the hash of the deal. */
  fairShuffle: FairShuffle;
};

/** The connection state of the players, as the server reports it
 *  (DESIGN.md 6): a dropped player may come back as long as the game exists.
 *  The fake client always reports both
 *  players connected. */
export type ConnectionState = {
  resignKept?: true;
  stopped?: true;
  you: 'connected' | 'reconnecting';
  /** When your connection was lost, in epoch milliseconds: how long it has
   *  been lost is the time since then. Absent while it is not being lost. */
  lostSince?: number;
  opponents: ('connected' | 'reconnecting' | 'gone')[];
};

/** What one player takes from a hand that ended. */
export type HandScore = {
  /** The penalty points of this hand. */
  points: number;
  /** The penalty points so far, this hand included. */
  total: number;
  /** The 1-based number of the milestone of the next hand. */
  milestone: number;
  /** Laid down in the hand that ended. In sudden death the milestone of such a
   *  player stays the last one. */
  advanced: boolean;
  /** How `points` are made up; absent in a race and in a hand stored without. */
  parts?: PointPart[];
};

/** A hand that ended while the game goes on, as the server reports it. */
export type HandSummary = {
  /** The number of the hand that ended. */
  handNumber: number;
  /** Who went out; null when the draw pile ran out. */
  wentOut: PlayerIndex | null;
  /** True when the discard went out; false after a lay down or a hit, which
   *  need no discard, and when nobody went out. */
  byDiscard: boolean;
  /** Whose melds the hit that went out joined; else absent. */
  meldOwner?: PlayerIndex;
  you: HandScore;
  opponents: HandScore[];
  /** Who starts the next hand. */
  starter: PlayerIndex;
  /** The next hand is a sudden-death hand on the last milestone. */
  suddenDeath: boolean;
  /** In a race, the second lay down ended the hand. */
  bothLaidDown?: true;
};

/** Everything one table screen renders. Never mutated: every change to the
 *  game produces a new object of this shape. */
export type TableView = {
  mode: ProfileId;
  handNumber: number;
  step: Step;
  secondsLeft: number;
  secondsTotal: number;
  /** The end of the current turn as epoch milliseconds (DESIGN.md 6), which
   *  the turn ring counts down to. Null when no turn runs: before the deal,
   *  while paused and after the end. Without it, secondsLeft is shown. */
  deadline: number | null;
  /** True when the turn timer is paused. */
  paused: boolean;
  /** The connection state of the players (DESIGN.md 6). */
  connection: ConnectionState;
  side: Side; // Flip: the side in play
  /** The seat on turn, counted from yours. */
  turn: PlayerIndex;
  you: YouView;
  /** The others, in the order of play from your seat. */
  opponents: OpponentView[];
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
  moveError: string | null;
  lastDraw: LastDraw | null;
  /** A game with a friend at your own pace (DESIGN.md 6): turns of days. */
  relaxed?: true;
  /** A race: the first through all milestones wins, without points. */
  race?: true;
  /** In such a game, what the opponent did while you were away. */
  recap?: string;
  /** The hand that just ended, until `closeHandSummary`; else null. */
  handSummary: HandSummary | null;
  /** The last block that this client saw happen: who lost a turn to it, and how
   *  many blocks came before, so two in a row differ. Absent until the first. */
  block?: { at: PlayerIndex; count: number };
  /** How often this client took the state anew after joining. A change of it
   *  is no news: it holds what happened while the client was away. */
  joins?: number;
};

export type LastDraw = { seat: PlayerIndex; source: 'pile' | 'discard' };

/** One scripted scene: everything the fake client needs to start a table.
 *  Scenes are built from real engine cards (see scenes.ts). */
export type SceneData = {
  mode: ProfileId;
  handNumber: number;
  step: Step;
  secondsLeft: number;
  secondsTotal: number;
  /** See TableView.deadline; only the scenes of a waiting game have one. */
  deadline: number | null;
  /** True when the turn timer is paused (DESIGN.md 6). */
  paused: boolean;
  side: Side;
  /** The seat on turn; absent in a game of two, where the step says it. */
  turn?: PlayerIndex;
  you: YouSeat;
  opponents: OpponentView[];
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
  lastDraw?: LastDraw;
  /** The text of a refused move. */
  moveError?: string;
  /** The first opponent is reconnecting. */
  away?: true;
  /** The end state of the scene, or null while the game runs. */
  result: GameResult | null;
  /** The scripted placement of hand cards into the milestone's requirement
   *  groups, one list of card ids per requirement in order: the fake's
   *  stand-in for the engine's planner. Ids of cards not in the hand, a
   *  scripted draw for example, are skipped when the sheet applies it. Null
   *  when the scene has no arrangement. */
  arrangement: CardId[][] | null;
  /** The hand that ended just before the scene, for the sheet that shows it. */
  handSummary?: HandSummary;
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
   *  and when the card is in the hand; ignored otherwise. `target` is the seat
   *  that loses a turn to a Block, while more than two play. */
  discard(cardId: CardId, target?: PlayerIndex): void;
  /** Lays down the milestone: one group per requirement, each checked with
   *  formMeld. Only in step 'play' and before laidDown; refused otherwise. */
  layDown(groups: readonly MeldGroup[]): Result<void, LayDownError>;
  /** Takes the lay down of this turn back, with the cards added since.
   *  Ignored unless `you.takeBack` is there in step 'play'. */
  takeBack(): void;
  /** `takeBack` and `layDown` in one step; refused like `layDown`, and then
   *  nothing changes. */
  changeLayDown(groups: readonly MeldGroup[]): Result<void, LayDownError>;
  /** Adds a card from your hand onto a laid-down meld (DESIGN.md 4): the
   *  engine's `hit` checks the fit and reports its error when the card does
   *  not fit. `owner` picks whose meld the card joins: 0 is your seat, 1 and up the
   *  opponents in the order of play. `end` picks the end a wild face joins on a sequence. Only
   *  in step 'play' and once your milestone is down (DESIGN.md 4); a card
   *  that is not in your hand, or a meld that is not there, reports
   *  'unknown-card'. A hit that empties your hand goes out: the step is
   *  'done', with no discard left to make. `secondCardId` adds a pair to a
   *  run of pairs, as the engine's `hitPair`. */
  hit(
    cardId: CardId,
    owner: PlayerIndex,
    meldIndex: number,
    end?: RunEnd,
    secondCardId?: CardId,
  ): Result<void, HitError | 'wrong-step' | 'must-lay-down-first' | 'unknown-card'>;
  /** Resigns the game: it ends with the opponent as winner (DESIGN.md 6: a
   *  resign is a normal loss). Ignored when the game is already over. */
  resign(): void;
  /** Ends the game as a win once the time of the opponent is over (DESIGN.md
   *  6). The server decides and may refuse; ignored on your own turn. */
  claimTimeout(): void;
  /** Asks for a rematch of a finished game, which the result then shows in
   *  `rematchAsked`. Ignored while the game runs. */
  rematch(): void;
  /** Drops `handSummary` from the view, on this device only. */
  closeHandSummary(): void;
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
  deadline: number | null;
  paused: boolean;
  side: Side;
  turn: PlayerIndex;
  you: YouSeat;
  opponents: OpponentView[];
  drawCount: number;
  drawTopOtherSide: Face | null;
  scriptedDraws: Card[];
  discardPile: Card[];
  drawnCardId: CardId | null;
  lastEvent: string | null;
  lastDraw: LastDraw | null;
  moveError: string | null;
  away: boolean;
  result: GameResult | null;
  arrangement: CardId[][] | null;
  handSummary: HandSummary | null;
  block?: TableView['block'];
};

function fakeClient(scene: SceneData): GameClient {
  const state: FakeState = {
    mode: scene.mode,
    handNumber: scene.handNumber,
    step: scene.step,
    secondsLeft: scene.secondsLeft,
    secondsTotal: scene.secondsTotal,
    deadline: scene.deadline,
    paused: scene.paused,
    side: scene.side,
    turn: scene.turn ?? (scene.step === 'done' ? 1 : 0),
    you: { ...scene.you, hand: [...scene.you.hand], melds: [...scene.you.melds] },
    opponents: scene.opponents.map(copyOpponent),
    drawCount: scene.drawCount,
    drawTopOtherSide: scene.drawTopOtherSide,
    scriptedDraws: [...scene.scriptedDraws],
    discardPile: [...scene.discardPile],
    drawnCardId: scene.drawnCardId,
    lastEvent: scene.lastEvent,
    lastDraw: scene.lastDraw ?? null,
    moveError: scene.moveError ?? null,
    away: scene.away === true,
    result: scene.result,
    arrangement: scene.arrangement,
    handSummary: scene.handSummary ?? null,
  };

  // The table just before the lay down of this turn, as the engine keeps it.
  let before: { hand: Card[]; melds: LaidMeld[]; theirs: LaidMeld[][] } | null = null;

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
      state.lastDraw = { seat: 0, source };
      notify();
    },

    discard(cardId, target) {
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
      delete state.you.takeBack;
      state.drawnCardId = null;
      if (faceOf(card, state.side).kind === 'block') {
        const at = target ?? 1;
        state.block = { at, count: (state.block?.count ?? 0) + 1 };
        if (state.opponents.length > 1) {
          state.opponents = state.opponents.with(at - 1, {
            ...state.opponents[at - 1]!,
            blocked: true,
          });
        }
      }
      state.turn = nextToPlay(state);
      notify();
    },

    layDown(groups) {
      const checked = checkLayDown(
        {
          mode: state.mode,
          step: state.step,
          laidDown: state.you.laidDown,
          milestone: state.you.milestone,
          hand: state.you.hand,
          side: state.side,
        },
        groups,
      );
      if (!checked.ok) {
        return checked;
      }
      const removedIds = new Set(groups.flatMap((group) => group.cardIds));
      const hand = state.you.hand.filter((card) => !removedIds.has(card.id));
      before = {
        hand: state.you.hand,
        melds: state.you.melds,
        theirs: state.opponents.map((opponent) => opponent.melds),
      };
      state.you = {
        ...state.you,
        hand,
        melds: checked.value,
        laidDown: true,
        // Going out ends the hand: nothing to take back.
        ...(hand.length > 0 && {
          takeBack: { groups: groups.map((group) => [...group.cardIds]), added: [] },
        }),
      };
      notify();
      return ok(undefined);
    },

    takeBack() {
      if (before === null || state.step !== 'play' || state.you.takeBack === undefined) {
        return;
      }
      delete state.you.takeBack;
      state.you = {
        ...state.you,
        hand: before.hand,
        melds: before.melds,
        laidDown: false,
        tookBack: true,
      };
      const { theirs } = before;
      state.opponents = state.opponents.map((opponent, index) => ({
        ...opponent,
        melds: theirs[index]!,
      }));
      notify();
    },

    changeLayDown(groups) {
      const { takeBack } = state.you;
      if (takeBack === undefined) {
        return err({ group: -1, error: 'wrong-step' });
      }
      const checked = checkLayDown(
        {
          mode: state.mode,
          step: state.step,
          laidDown: false,
          milestone: state.you.milestone,
          hand: handBeforeLayDown(state),
          side: state.side,
        },
        groups,
      );
      if (!checked.ok) {
        return checked;
      }
      this.takeBack();
      return this.layDown(groups);
    },

    hit(cardId, owner, meldIndex, end, secondCardId) {
      if (state.step !== 'play') {
        return err('wrong-step');
      }
      if (!state.you.laidDown) {
        return err('must-lay-down-first');
      }
      const card = state.you.hand.find((candidate) => candidate.id === cardId);
      const second = state.you.hand.find((candidate) => candidate.id === secondCardId);
      if (card === undefined || (secondCardId !== undefined && second === undefined)) {
        return err('unknown-card');
      }
      // The seat whose melds the card joins: 0 is you, then the opponents.
      const ownerMelds = (owner === 0 ? state.you : state.opponents[owner - 1])?.melds ?? [];
      const meld = ownerMelds[meldIndex];
      if (meld === undefined) {
        // The seam's error set has no meld error: a meld that is not there
        // reports 'unknown-card', like a card that is not in the hand.
        return err('unknown-card');
      }
      const hitMeld =
        second === undefined
          ? hit(meld, card, state.side, end)
          : hitPair(meld, [card, second], state.side);
      if (!hitMeld.ok) {
        return err(hitMeld.error);
      }
      // Replace the meld on its owner, then take the card out of the hand;
      // the two patches merge when you hit your own meld.
      const newMelds = ownerMelds.map((m, i) => (i === meldIndex ? hitMeld.value : m));
      const hand = state.you.hand.filter((c) => c.id !== cardId && c.id !== secondCardId);
      if (owner === 0) {
        state.you = { ...state.you, hand, melds: newMelds };
      } else {
        state.you = { ...state.you, hand };
        state.opponents = state.opponents.with(owner - 1, {
          ...state.opponents[owner - 1]!,
          melds: newMelds,
        });
      }
      if (state.you.takeBack !== undefined) {
        const added = secondCardId === undefined ? [cardId] : [cardId, secondCardId];
        state.you = {
          ...state.you,
          takeBack: { ...state.you.takeBack, added: [...state.you.takeBack.added, ...added] },
        };
      }
      if (hand.length === 0) {
        // Going out by a hit ends the hand (DESIGN.md 4).
        delete state.you.takeBack;
        state.step = 'done';
        state.drawnCardId = null;
      }
      notify();
      return ok(undefined);
    },

    claimTimeout() {
      const { result, step, deadline } = state;
      if (result !== null || step !== 'done' || deadline === null || Date.now() < deadline) {
        return; // ignored: the time of the opponent is not over
      }
      if (state.opponents.length > 1) {
        // Going on without the player on turn: they are out.
        const gone = state.turn - 1;
        state.opponents = state.opponents.with(gone, { ...state.opponents[gone]!, out: true });
        state.turn = nextToPlay(state);
        if (state.turn === 0) {
          state.step = 'draw';
        }
        notify();
        return;
      }
      state.result = { ...resignedResult(state), winner: 0, endReason: 'timeout-forfeit' };
      notify();
    },

    resign() {
      if (state.result !== null) {
        return; // ignored: the game is already over
      }
      state.result = resignedResult(state);
      state.step = 'done';
      notify();
    },

    rematch() {
      if (state.result === null) {
        return; // ignored: the game is still in play
      }
      // The scripted opponent never answers.
      state.result = {
        ...state.result,
        rematchAsked: { ...state.result.rematchAsked, you: true },
      };
      notify();
    },

    closeHandSummary() {
      state.handSummary = null;
      notify();
    },

    arrangement: () =>
      state.arrangement === null ? null : state.arrangement.map((ids) => [...ids]),

    result: () => state.result,
  };
}

/** The hand as it was before the lay down of this turn, which is what a change
 *  lays down from: your hand, the cards of the lay down and those added to
 *  groups since. Your hand when there is nothing to change. */
export function handBeforeLayDown(table: {
  you: Pick<YouSeat, 'hand' | 'melds' | 'takeBack'>;
  opponents: Pick<OpponentView, 'melds'>[];
}): Card[] {
  const { hand, melds, takeBack } = table.you;
  if (takeBack === undefined) {
    return hand;
  }
  const back = new Set([...takeBack.groups.flat(), ...takeBack.added]);
  const laid = [...melds, ...table.opponents.flatMap((opponent) => opponent.melds)].flatMap(
    (meld) => meld.cards,
  );
  return [...hand, ...laid.filter((card) => back.has(card.id))];
}

/** The local check of a lay down, shared by the fake and the server client:
 *  one group per requirement of the milestone, each checked with `formMeld`.
 *  Returns the melds the groups form; nothing is changed. */
export function checkLayDown(
  table: {
    mode: ProfileId;
    step: Step;
    laidDown: boolean;
    /** 1-based number of the milestone in progress. */
    milestone: number;
    hand: readonly Card[];
    side: Side;
  },
  groups: readonly MeldGroup[],
): Result<LaidMeld[], LayDownError> {
  if (table.step !== 'play') {
    return err({ group: -1, error: 'wrong-step' });
  }
  if (table.laidDown) {
    return err({ group: -1, error: 'already-laid-down' });
  }
  const milestone = getProfile(table.mode).milestones[table.milestone - 1];
  if (milestone === undefined) {
    return err({ group: -1, error: 'unknown-milestone' });
  }
  // One group per requirement: a call with fewer or more groups than the
  // milestone asks for never forms the milestone, so refuse it up front.
  if (groups.length !== milestone.requirements.length) {
    return err({ group: -1, error: 'wrong-group-count' });
  }

  const laid: LaidMeld[] = [];
  const usedIds = new Set<CardId>();
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    const requirement = milestone.requirements[i];
    if (requirement === undefined) {
      return err({ group: i, error: 'too-many-groups' });
    }
    const cards: Card[] = [];
    for (const cardId of group.cardIds) {
      if (usedIds.has(cardId)) {
        return err({ group: i, error: 'unknown-card' });
      }
      const card = table.hand.find((candidate) => candidate.id === cardId);
      if (card === undefined) {
        return err({ group: i, error: 'unknown-card' });
      }
      cards.push(card);
      usedIds.add(cardId);
    }
    const meld = formMeld(
      requirement,
      cards,
      table.side,
      group.runStart === undefined ? undefined : { runStart: group.runStart },
    );
    if (!meld.ok) {
      return err({ group: i, error: meld.error });
    }
    laid.push(meld.value);
  }
  return ok(laid);
}

/** The first word of a player name, for short lines of text. */
export function firstName(name: string): string {
  return name.split(' ')[0] ?? name;
}

/** The initials of a player name, as an avatar shows them: the first letter
 *  of the first two words, in upper case. The opponent view of the table
 *  carries no `initials` field, unlike `PlayerCard` (issue #157). */
export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter((word) => word !== '')
      .slice(0, 2)
      // By whole characters, so that an emoji is not cut in half.
      .map((word) => Array.from(word)[0])
      .join('')
      .toUpperCase()
  );
}

/** The end state a resignation produces: the opponent wins (DESIGN.md 6: a
 *  resign is a normal loss). The fake holds no hand history, rating record
 *  or KPI data: it serves the points the players carry, no rating and no
 *  tiles. The player rows carry the sample identities of the
 *  fake account client. */
function resignedResult(state: FakeState): GameResult {
  return {
    winner: 1,
    endReason: 'resign',
    rematchAsked: { you: false, opponents: state.opponents.map(() => false) },
    rematchGameId: null,
    hands: [],
    minutes: 0,
    players: [
      {
        name: state.you.name,
        initials: 'AR',
        avatarColor: '#1F4A47',
        milestonesDone: state.you.milestone - 1,
        points: state.you.points,
      },
      ...state.opponents.map((opponent) => ({
        name: opponent.name,
        initials: initials(opponent.name),
        avatarColor: opponent.avatarColor,
        milestonesDone: opponent.milestone - 1,
        points: opponent.points,
      })),
    ],
    rating: null,
    kpis: [],
    fairShuffle: SAMPLE_SHUFFLE,
  };
}

/** The progress of the milestone in hand, from the engine's hand planner: the
 *  planner assigns the hand's cards across the requirements so no card counts
 *  toward more than one group, and reports how many cards are still away. The
 *  hand is seen from the side in play, the way the planner takes it. A profile
 *  with no milestone of that number reports no groups. */
export function milestoneProgress(
  mode: ProfileId,
  number: number,
  cards: readonly Card[],
  side: Side,
): MilestoneProgress {
  const { milestones } = getProfile(mode);
  const milestone = milestones[number - 1];
  const base = { milestone: number, total: milestones.length };
  if (milestone === undefined) {
    return { ...base, label: '', groups: [], away: 0, ready: [] };
  }
  const hand = cards.map((card) => ({ id: card.id, face: faceOf(card, side) }));
  const plan = planMilestone(hand, milestone);
  return {
    ...base,
    label: milestone.label,
    groups: milestone.requirements.map((requirement, index) => ({
      requirement,
      have: plan.placed[index] ?? 0,
    })),
    away: plan.missing,
    ready: plan.groups?.flatMap((group) => group.cardIds) ?? [],
  };
}

const copyOpponent = (opponent: OpponentView): OpponentView => ({
  ...opponent,
  melds: [...opponent.melds],
  otherSide: [...opponent.otherSide],
});

/** Builds a fresh view object from the state. The views the screens hold are
 *  never mutated; every change replaces the whole object. */
function render(state: FakeState): TableView {
  return {
    mode: state.mode,
    handNumber: state.handNumber,
    step: state.step,
    secondsLeft: state.secondsLeft,
    secondsTotal: state.secondsTotal,
    deadline: state.deadline,
    paused: state.paused,
    // Only an `away` scene has a player who is not connected (DESIGN.md 6).
    connection: {
      you: 'connected',
      opponents: state.opponents.map((_, index) =>
        state.away && index === 0 ? 'reconnecting' : 'connected',
      ),
    },
    side: state.side,
    turn: state.turn,
    you: {
      ...state.you,
      hand: [...state.you.hand],
      melds: [...state.you.melds],
      progress: milestoneProgress(state.mode, state.you.milestone, state.you.hand, state.side),
    },
    opponents: state.opponents.map(copyOpponent),
    drawCount: state.drawCount,
    drawTopOtherSide: state.drawTopOtherSide,
    discardTop:
      state.discardPile.length > 0 ? state.discardPile[state.discardPile.length - 1]! : null,
    discardCount: state.discardPile.length,
    drawnCardId: state.drawnCardId,
    lastEvent: state.lastEvent,
    moveError: state.moveError,
    lastDraw: state.lastDraw,
    handSummary: state.handSummary,
    ...(state.block !== undefined && { block: state.block }),
  };
}

/** The client of the game being played; null outside a game. */
export const GameContext = TableContext as Context<GameClient | null>;

/** The current table view. Subscribes to the client in `GameContext` and
 *  re-renders on every change. Throws outside a provider with a client. */
export function useGameView(): TableView {
  const view = useViewOf(useContext(GameContext));
  if (view === null) {
    throw new Error('useGameView must be used within a GameContext.Provider with a client');
  }
  return view;
}
