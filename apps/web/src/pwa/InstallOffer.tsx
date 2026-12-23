import type { JSX } from 'react';

import { useInstall } from './install';
import styles from './InstallOffer.module.css';

/** The way to install the app on Profile, when this browser has one. */
export function InstallOffer(): JSX.Element | null {
  const { way, install } = useInstall();
  if (way === 'none') return null;
  if (way === 'iphone') {
    return <p className={styles.hint}>To install: Share, then Add to Home Screen.</p>;
  }
  return (
    <button type="button" className={styles.button} onClick={install}>
      Install on this phone
    </button>
  );
}
