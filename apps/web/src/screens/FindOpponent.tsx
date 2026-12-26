import { useState } from 'react';
import type { JSX } from 'react';

import type { ModeId } from '@milestones/engine';

import { passOnSwitch } from '../data/passOn';
import { usePlayer } from '../data/player';
import { usePush } from '../data/push';
import { usePace } from '../data/pace';
import dialog from '../ui/Dialog.module.css';
import { useSheetFocus } from '../ui/useSheetFocus';
import styles from './FindOpponent.module.css';
import { modeName } from './modes';
import { PaceChoice } from './PaceChoice';
import { useSearch } from './useSearch';

const TITLE_ID = 'find-opponent-title';

/** Set once notifications were offered here, for this visit of the tab. */
const OFFERED_KEY = 'milestones.search.offered';

/** The offer to turn notifications on, while they are off, once per visit. */
function PushOffer(): JSX.Element | null {
  const { state } = usePlayer();
  const push = usePush(state.status === 'signed-in' ? state.player.id : '');
  // Read once: the offer stays while this sheet is open.
  const [offered] = useState(() => sessionStorage.getItem(OFFERED_KEY) !== null);
  if (offered || push.state !== 'off') return null;
  sessionStorage.setItem(OFFERED_KEY, '1');
  return <Offer push={push} />;
}

function Offer({ push }: { push: ReturnType<typeof usePush> }): JSX.Element {
  return (
    <>
      <button type="button" className={styles.cancel} disabled={push.busy} onClick={push.turnOn}>
        Turn on notifications
      </button>
      {push.failed && (
        <p className={styles.text} role="alert">
          That did not work. Try again.
        </p>
      )}
    </>
  );
}

/** The sheet that asks how to play a stranger, live or over days, and says what
 *  the search does, before it starts. The choice is that of Play a friend. */
export function FindOpponent(props: {
  mode: ModeId;
  race: boolean;
  onWaiting: () => void;
  onClose: () => void;
}): JSX.Element {
  const { search, searchLive, busy, message } = useSearch();
  const [pace, setPace] = usePace();
  const live = pace === 'live';
  const passOn = passOnSwitch.use();
  // A search that is on its way cannot be called off: the sheet stays until
  // the answer, which opens the game or shows the search with Stop.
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
          Play somebody new
        </h2>
        <PaceChoice pace={pace} disabled={busy} onChange={setPace} />
        <p className={styles.text}>
          We look for somebody who wants to play {modeName(props.mode, props.race)}{' '}
          {live
            ? 'now too.'
            : 'too. You each get up to 3 days per turn. We tell you when it starts.'}
        </p>
        {props.mode === 'pileup' && !passOn && (
          <p className={styles.text}>Against strangers draw cards can be passed on</p>
        )}
        {!live && <PushOffer />}
        {message !== null && (
          <p className={styles.text} role="alert">
            {message}
          </p>
        )}
        <div className={dialog.footer}>
          <button
            type="button"
            className={styles.search}
            disabled={busy}
            onClick={() => {
              if (live) {
                void searchLive(props.mode, props.race);
              } else {
                void search(props.mode, props.race, props.onWaiting);
              }
            }}
          >
            Search
          </button>
          <button type="button" className={styles.cancel} disabled={busy} onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}
