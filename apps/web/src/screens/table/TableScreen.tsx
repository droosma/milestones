import {
  type JSX,
  type ReactNode,
  type Ref,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  type CardId,
  type PlayerIndex,
  type ProfileId,
  faceOf,
  getProfile,
} from '@milestones/engine';

import {
  type GameClient,
  GameContext,
  blockTargets,
  createFakeGameClient,
  useGameView,
} from '../../data/game';
import { useOffline } from '../../data/offline';
import { useCardMotion } from '../../motion/useCardMotion';
import { useGameSounds } from '../../sound/useGameSounds';
import { isCompactTable, useSizes } from '../../ui/useSizes';
import { ResultView } from '../ResultScreen';
import { ActionBar } from './ActionBar';
import { BlockChoice } from './BlockChoice';
import { Board } from './Board';
import { ClaimTimeout } from './ClaimTimeout';
import handStyles from './Hand.module.css';
import { Hand } from './Hand';
import { sortHand, useHandOrder } from './handOrder';
import { HandEndSheet } from './HandEndSheet';
import { type Hitting, LaidCards } from './LaidCards';
import { LayDownSheet } from './LayDownSheet';
import { MilestonePanel } from './MilestonePanel';
import { StepLine } from './StepLine';
import { TableGroups } from './TableGroups';
import styles from './Table.module.css';
import { usableCards } from './usableCards';

/** A short English text for every error `hit` reports. */
const HIT_ERROR_TEXT = {
  'card-does-not-fit': 'That card does not fit this meld',
  'run-is-full': 'This run is full',
  'contains-block': 'A block cannot join a meld',
  'invalid-meld': 'This meld cannot take cards',
  'wrong-step': 'You cannot hit right now',
  'must-lay-down-first': 'Lay down your milestone first',
  'unknown-card': 'That card or meld is no longer there',
} satisfies Record<HitErrorName, string>;

type HitErrorName = Extract<ReturnType<GameClient['hit']>, { ok: false }>['error'];

/** The box of the table. On a phone it is as high as the visible window; the
 *  marks let the style sheets follow the steps of useSizes. */
export function TableFrame(props: {
  ref: Ref<HTMLDivElement>;
  mode: ProfileId;
  children: ReactNode;
}): JSX.Element {
  const sizes = useSizes();
  const flip = getProfile(props.mode).deck === 'flip';
  return (
    <div
      ref={props.ref}
      className={styles.screen}
      data-phone={!sizes.wide || undefined}
      data-compact={isCompactTable(sizes, flip) || undefined}
      data-tight={sizes.compact === 2 || undefined}
    >
      {props.children}
    </div>
  );
}

/** The board and the hand slot of the table: the milestone panel, the meld
 *  area, the hand and the action bar, as the bottom of
 *  docs/design/Main.dc.html draws them, with the Flip panel of
 *  docs/design/Flip.dc.html on the Flip table. The selection lives here, so
 *  the hand, the action bar and the melds of both players share it. The `key`
 *  of the scene resets it when the scene changes. */
export function TableBody(props: { onLayDown?: () => void; after?: ReactNode }): JSX.Element {
  const view = useGameView();
  const client = useContext(GameContext);
  const offline = useOffline();
  const [selectedId, setSelectedId] = useState<CardId | null>(null);
  const { wide, groupMeld } = useSizes();
  const [order, setOrder] = useHandOrder();
  const [hitError, setHitError] = useState<HitErrorName | null>(null);
  // Taps on a hand card before the draw, counted for the step line.
  const [nudge, setNudge] = useState(0);
  if (nudge > 0 && view.step !== 'draw') {
    setNudge(0);
  }
  // The Block that waits for the choice of who loses a turn.
  const [blocking, setBlocking] = useState<CardId | null>(null);
  if (blocking !== null && (view.step !== 'play' || offline)) {
    setBlocking(null);
  }
  const group = view.opponents.length > 1;
  // The Flip table follows docs/design/Flip.dc.html: its milestone panel
  // carries no group chips and no trail, unlike the other modes.
  const flip = getProfile(view.mode).deck === 'flip';
  // A selection that left the hand, by a discard, a lay down or a hit, is gone.
  const selectedCard = view.you.hand.find((card) => card.id === selectedId) ?? null;
  // Outside your turn no card shows as selected: nothing looks tappable.
  const selected = view.step === 'done' ? null : (selectedCard?.id ?? null);
  // The drawn card stands up until the first selection of the turn. The turn
  // lasts as long as the play step, also over a lay down and a take back.
  const [drawSeen, setDrawSeen] = useState(false);
  if (drawSeen !== (view.step === 'play' && (drawSeen || selected !== null))) {
    setDrawSeen(!drawSeen);
  }

  // Melds are targets only in the play step, once your milestone is down
  // (DESIGN.md 4). Which melds take the card is the engine's answer.
  const hitting = (owner: PlayerIndex): Hitting | undefined =>
    view.step === 'play' && view.you.laidDown && selectedCard !== null
      ? {
          card: selectedCard,
          hand: view.you.hand,
          onHit: (...[meldIndex, end, secondCardId]) => {
            const result =
              secondCardId === undefined
                ? client?.hit(selectedCard.id, owner, meldIndex, end)
                : client?.hit(selectedCard.id, owner, meldIndex, end, secondCardId);
            setHitError(result === undefined || result.ok ? null : result.error);
          },
        }
      : undefined;

  // With three and more, a Block asks who loses a turn, unless one can only be
  // chosen. The last card goes out, so it asks nothing.
  const discard = (id: CardId): void => {
    const card = view.you.hand.find((candidate) => candidate.id === id);
    const targets = blockTargets(view);
    const asks =
      group &&
      view.you.hand.length > 1 &&
      card !== undefined &&
      faceOf(card, view.side).kind === 'block';
    if (asks && targets.length > 1) {
      setBlocking(id);
    } else if (asks && targets.length === 1) {
      client?.discard(id, targets[0]);
    } else {
      client?.discard(id);
    }
  };

  // Beside the piles on a wide window, above the hand on a phone. The order in
  // the page follows the eye, so the elements move and not only their boxes.
  const milestonePanel = (
    <MilestonePanel
      progress={view.you.progress}
      laidDown={view.you.laidDown}
      note={
        view.side === 'wild' ? 'Wild side: pick the color when you lay the cards down.' : undefined
      }
      showProgress={!flip}
    />
  );
  const meldArea = view.you.laidDown ? (
    <div className={handStyles.meldAreaFilled} data-anchor="melds">
      <LaidCards
        seat={0}
        melds={view.you.melds}
        side={view.side}
        owner="your"
        label="Your laid-down melds"
        hitting={hitting(0)}
        grouped={group}
        width={wide && group ? groupMeld : undefined}
      />
    </div>
  ) : (
    <div className={handStyles.meldArea} data-zone="melds" data-owner={0}>
      Lay down your milestone to play cards here
    </div>
  );

  const stepLine = <StepLine nudge={nudge} />;
  const sort = (
    <button
      type="button"
      className={handStyles.sort}
      onClick={() => {
        setOrder(order === 'number' ? 'color' : 'number');
      }}
    >
      Sorted by {order}
    </button>
  );

  return (
    <>
      <Board
        onDiscard={
          view.step === 'play' && selected !== null && !offline
            ? () => {
                discard(selected);
              }
            : undefined
        }
        hitting={hitting}
        left={wide ? milestonePanel : undefined}
        right={wide ? meldArea : undefined}
        below={
          wide ? undefined : (
            <>
              {milestonePanel}
              {group ? <TableGroups hitting={hitting} /> : meldArea}
            </>
          )
        }
      />
      {view.handSummary !== null && <HandEndSheet summary={view.handSummary} />}
      {blocking !== null && (
        <BlockChoice
          onChoose={(seat) => {
            client?.discard(blocking, seat);
            setBlocking(null);
          }}
          onCancel={() => {
            setBlocking(null);
          }}
        />
      )}
      {/* On a phone this part stays at the bottom of the window. */}
      <div className={styles.handSlot}>
        <div className={handStyles.handArea}>
          {wide && !group ? (
            stepLine
          ) : (
            <div className={handStyles.instruction}>
              {stepLine}
              {sort}
            </div>
          )}
          <ClaimTimeout />
          {props.after}
          {hitError !== null && (
            <div className={styles.errorLine} role="alert">
              {HIT_ERROR_TEXT[hitError]}
            </div>
          )}
          {wide && !group && sort}
          <Hand
            cards={sortHand(view.you.hand, view.side, order)}
            side={view.side}
            selectedId={selected}
            usable={usableCards(view)}
            raisedId={drawSeen ? null : view.drawnCardId}
            disabled={view.step === 'done'}
            onSelect={(id) => {
              if (view.step === 'draw') {
                setNudge((count) => count + 1);
              }
              setSelectedId(id);
              setHitError(null);
            }}
          />
          <ActionBar selectedId={selected} onLayDown={props.onLayDown} onDiscard={discard} />
        </div>
      </div>
    </>
  );
}

/** The table screen: a `GameContext` provider over the scripted scene of the
 *  route, with the board and the hand slot at the bottom. The `sheet` prop names
 *  the sheet over the dimmed table; 'laydown' opens the lay-down sheet of
 *  LayDownSheet.tsx. Once the game has a result, the screen shows it in place
 *  of the table. */
export function TableScreen(props: { scene: string; sheet: 'laydown' | null }): JSX.Element {
  // One fake client per scene, rebuilt only when the scene changes.
  const client = useMemo(() => createFakeGameClient(props.scene), [props.scene]);
  const result = useSyncExternalStore(client.subscribe, client.result);
  const table = useRef<HTMLDivElement>(null);
  useCardMotion(table, client);
  useGameSounds(client);
  if (result !== null) {
    return <ResultView key={props.scene} client={client} />;
  }
  return (
    <GameContext.Provider value={client}>
      <TableFrame ref={table} mode={client.view().mode}>
        <TableBody key={props.scene} />
        {props.sheet === 'laydown' ? <LayDownSheet /> : null}
      </TableFrame>
    </GameContext.Provider>
  );
}
