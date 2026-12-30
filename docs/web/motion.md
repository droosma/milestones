# Milestones web app: motion, celebrations and sounds

## Card motion

Cards travel on the table instead of jumping. `motions.ts` of `src/motion/`
holds pure functions: given the view and the card positions before and after a
change, they say which card flies from where. `useCardMotion.ts` does the DOM
work with the Web Animations API. `GameScreen` and `TableScreen` call the hook,
above `TableBody`, which every hand draws anew.

The hook finds a card by `data-card` (the `motion` prop of `Card`) and its place
by the `data-zone` around it. It measures when the client reports a change,
before React draws it, and again after.

| Change                              | What moves                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| You draw from the draw pile         | to its place in the hand, turning over, 520 ms; in Flip it starts with the side the pile shows                                       |
| You draw from the discard pile      | straight to the hand, 520 ms                                                                                                         |
| You discard, lay down or add a card | from the hand to the place, 420 ms                                                                                                   |
| The opponent draws                  | from the pile to their cards, 520 ms                                                                                                 |
| The opponent plays a card           | from the last of their cards, turning over, 420 ms                                                                                   |
| Cards stay in their place           | they close the gap in 260 ms                                                                                                         |
| A new hand                          | dealt from the draw pile, 60 ms apart, to both players; with a [Hand-end sheet](table.md#hand-end-sheet) open, once the sheet closes |
| Flip changes the side               | the cards on the table turn over                                                                                                     |

The rules of all motion:

- It follows the view. It changes no rule and no state.
- A copy flies in a layer above the table and below the sheets. The real card is
  in its place, transparent until the copy lands, so a tap works at once. The
  layer is `aria-hidden` and `inert`, and takes no tap.
- The move that ends a hand has no place in the new hand. The cards of the
  player who went out leave the old table for the discard pile or the melds
  (`finalMove`), above the sheet of that hand. `meldOwner` of the hand summary
  says whose melds a hit joined. The move that ends a game still lands when the
  result has taken the place of the table.
- The cards of the opponent's other side are followed by their face, because
  their ids only count places.
- A card that was dragged to a target travels from where it was let go
  (`holdCard`). A card that comes back glides to its place in 260 ms.
- A change that moves a card drops what still runs; nothing is queued.
- A first load, a hidden browser tab, `prefers-reduced-motion` and the switch
  _Motion and vibration_ show the table without motion.
- No inline `<style>` and no `style` attribute in the markup: the
  Content-Security-Policy stays as it is.

Selecting a card lifts it smoothly (`Card.module.css`).

## Celebrations

The big moments of a game are felt. `useCardMotion` asks `momentsBetween`
(`src/motion/moments.ts`) what a change of the view brought, and
`celebrate.ts` shows it.

| Moment                 | What shows                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| You lay down           | a burst of the four card shapes and "Milestone 4!" above your cards; the segment of your trail fills                                     |
| The opponent lays down | "Laid down" at their milestone trail; its segment fills                                                                                  |
| A block                | "Blocked!" at the opponent, or "You are blocked" at your hand, with a short shake                                                        |
| Your turn comes        | the timer ring (against the bot, the turn mark) pulses once and a phone vibrates for 35 ms, only when the browser allows it              |
| A hand ends            | the points of the [Hand-end sheet](table.md#hand-end-sheet) count up in 850 ms (`CountUp.tsx`); screen readers get the exact number only |
| You win                | three bursts from the trophy of the result. A loss, or a game that was over when this device opened it (`GameResult.replay`), has none   |

- A player is celebrated for a lay down once per hand: not again after a change
  or a take back. The other player sees the cards go back to the hand and come
  again, and the line "<name> changed the cards on the table".
- A label lasts 1.2 s and is smaller on a phone. `freeSpot` puts it at the free
  place nearest to its anchor, so it covers no card and no button; with no free
  place or with a dialog open it is left out. It also keeps out of the room
  that a card of the hand lifts into when it is selected or under a mouse. It
  goes when the hand ends, when the screen changes, when the window resizes or
  scrolls, and when a card or a button comes to lie under it. A resize or
  scroll stops nothing else: a moment that still waits shows.
- A moment shows once. The first view of a table, after a load or a reload, is
  no moment. A block is one because `TableView.block` counts the blocks that
  this client saw happen.
- While the opponent plays, their panel has a soft gold edge. That is no motion
  and stays.

Every screen has a soft light in the middle and a very faint print of the four
shapes (`tokens.css`, `public/shapes.svg`). Screens fade in, sheets and dialogs
rise in and buttons give way when pressed (`styles/motion.css`).

The switch **Motion and vibration** on [Profile](account.md#profile) turns all motion and vibration
off on this device (`src/motion/preference.ts`). With it off, or with
`prefers-reduced-motion`, nothing moves or vibrates.

## Sounds

Short, soft sounds follow the moments of the motion. They are tones and noise
made with the Web Audio API, so there is no audio file and the
Content-Security-Policy stays as it is. `src/sound/`:

- `sounds.ts` holds each sound as data: its voices with length and peak level.
- `cues.ts` holds pure functions: which sounds a change of the view brings, and
  how loud. A move of the opponent plays at 45 percent of your own.
- `speaker.ts` makes the sounds. `useGameSounds.ts` plays them for `GameScreen`
  and `TableScreen`.

| Sound       | When                                          | Length |
| ----------- | --------------------------------------------- | ------ |
| `draw`      | a card is drawn                               | 0.11 s |
| `discard`   | a card is discarded, but not a block          | 0.09 s |
| `add`       | a card joins a meld                           | 0.15 s |
| `milestone` | a milestone is laid down                      | 0.56 s |
| `deal`      | a hand is dealt, or the hand-end sheet closes | 0.30 s |
| `block`     | a block                                       | 0.25 s |
| `your-turn` | your turn comes                               | 0.42 s |
| `hand-end`  | a hand ends                                   | 0.56 s |
| `win`       | you win                                       | 0.91 s |
| `lose`      | the opponent wins                             | 0.85 s |

The rules:

- One change gives one sound of a kind, also for several cards.
- The first view of a table, after a load or a reload, has no sound, and nor has
  the state after a reconnect (`TableView.joins`) or a game that ended meanwhile
  (`GameResult.resumed`). The one exception is a first hand that nobody has
  played in, which sounds as a deal.
- A browser allows sound only after a tap. `listenForTap` of `speaker.ts` makes
  the audio context then; before that a sound is dropped, not saved.
- A hidden page plays only `your-turn`.
- Where the browser can tell the kind of sound (`navigator.audioSession`,
  Safari), it is `ambient`, so music of another app plays on.
- Without Web Audio the game goes on without sound and without an error.

The switch **Sound**, in the game menu of the table and on [Profile](account.md#profile), turns all
sound off on this device, also what plays at that moment. It is apart from
**Motion and vibration**.

## Pile-up

`usePileMotion.ts` uses the flights and the bursts above. `pileMotions.ts` says
what moves.

| Change              | What moves                                                         |
| ------------------- | ------------------------------------------------------------------ |
| A card is played    | from your hand, or from the seat of its player, to the pile        |
| Cards are drawn     | one after the other to your hand or their seat, at most 1 s in all |
| A penalty grows     | the badge pops; it is larger with a larger penalty                 |
| The direction turns | the direction line turns over                                      |
| A hand ends         | the points count up; if you won it, a burst from your row          |
| A new hand          | dealt once the sheet closes                                        |
| Your turn, you win  | as in the other modes                                              |

`src/sound/pileCues.ts` uses the sounds above and one more: `pass` (0.24 s), when
a penalty is passed on. The switches, reduced motion and the rules of a failed
motion or sound are as above.

## Blind Dozen

`useDozenMotion.ts` uses the flights and the celebrations above.
`dozenMotions.ts` says what moves, from the events of the move.

| Change              | What moves                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| A card is drawn     | from the draw pile to your held place, turning over, or to the panel of its player             |
| A card is swapped   | the new one from the held place or its pile to the slot, the old one to the discard pile       |
| A card is turned up | it turns over, and the drawn card goes to the discard pile                                     |
| A column is cleared | after the card landed, its three cards lift off to the discard pile                            |
| A hand ends         | on the sheet, the face-down cards turn up, one player after the other, and the points count up |
| Your turn, you win  | as in the other modes                                                                          |

`src/sound/dozenCues.ts` uses the sounds above: `draw`, `discard` for a swap or
a card turned up, `add` for a cleared column, `deal`, `hand-end`, `your-turn`,
`win` and `lose`. The switches, reduced motion and the rules of a failed motion
or sound are as above.

## Step-up

`useStepupMotion.ts` uses the flights and the celebrations above.
`stepupMotions.ts` says what moves, from the events of the move.

| Change                    | What moves                                                                    |
| ------------------------- | ----------------------------------------------------------------------------- |
| A card is played          | from your hand or pile, or from the panel of its player, to the building pile |
| The own pile shows a card | the next card turns over                                                      |
| A building pile is full   | after its last card landed, the pile lifts off                                |
| A card is discarded       | from your hand, or from the panel of its player, to the discard pile          |
| Your turn, you win        | as in the other modes                                                         |

The plays of another player start 300 ms after each other while earlier ones
still move, and all of them end within 2 seconds. Your own play starts at once.
A building pile shows its older top card until the earlier card to it has
landed.
`src/sound/stepupCues.ts` uses the sounds above: `add` for a played card,
`milestone` for a full pile, `discard`, `deal`, `your-turn`, `win` and `lose`.
The switches, reduced motion and the rules of a failed motion or sound are as
above.
