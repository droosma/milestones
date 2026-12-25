import type { JSX } from 'react';

import { useInstall } from './install';
import styles from './InstallOffer.module.css';

const HINTS = {
  iphone: 'To install: Share, then Add to Home Screen.',
  android: 'To install: open the browser menu, then Install app or Add to Home screen.',
  brave:
    'Brave can only add a shortcut that opens in Brave. To install the app, open this site in Chrome.',
};

/** The way to install the app on Profile, when this browser has one. */
export function InstallOffer(): JSX.Element | null {
  const { way, offered, install } = useInstall();
  if (way === 'none') return null;
  return (
    <>
      {way !== 'prompt' && <p className={styles.hint}>{HINTS[way]}</p>}
      {offered && (
        <button type="button" className={styles.button} onClick={install}>
          {way === 'brave' ? 'Add a shortcut' : 'Install on this phone'}
        </button>
      )}
    </>
  );
}
