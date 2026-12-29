import type { JSX } from 'react';

import { gameOf } from '@milestones/engine';
import type { ListedFriend } from '@milestones/protocol';

import { useGameChoice } from '../data/gameChoice';
import { usePace } from '../data/pace';
import { raceSwitch } from '../data/race';
import { useInvite } from '../data/useInvite';
import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './FriendChoice.module.css';
import { GamePicker } from './GamePicker';
import { modeName, PICKER_GAMES } from './modes';
import { PaceChoice } from './PaceChoice';
import { GAME_CHOICES } from './games/options';
import { RaceSwitch } from './RaceSwitch';

const TITLE_ID = 'invite-sheet-title';

/** The sheet behind Invite on Friends: the pace, the game and version with
 *  their switches, as on Home, and the invite itself. It starts with what was
 *  chosen last. */
export function InviteSheet(props: { friend: ListedFriend; onClose: () => void }): JSX.Element {
  const { invite, busy, message } = useInvite();
  const [pace, setPace] = usePace();
  const race = raceSwitch.use();
  const choice = useGameChoice(PICKER_GAMES);
  const mode = choice.version;
  const { Switches } = GAME_CHOICES[gameOf(mode).id];
  // A request on its way cannot be taken back, so the sheet stays until it is
  // answered.
  const { ref, onKeyDown } = useSheetFocus(() => {
    if (!busy) props.onClose();
  });
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          Invite {props.friend.name} to {modeName(mode, race)}
        </h2>
        <PaceChoice pace={pace} disabled={busy} onChange={setPace} />
        <GamePicker games={PICKER_GAMES} choice={choice}>
          <RaceSwitch mode={mode} disabled={busy} />
          {Switches && <Switches disabled={busy} />}
        </GamePicker>
        {message !== null && (
          <p className={styles.note} role="alert">
            {message}
          </p>
        )}
        <div className={`${styles.footer} ${dialog.footer}`}>
          <button
            type="button"
            className={styles.invite}
            disabled={busy}
            onClick={() => {
              void invite(props.friend, mode, pace, race);
            }}
          >
            Send invite
          </button>
          <button type="button" className={styles.link} disabled={busy} onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}
