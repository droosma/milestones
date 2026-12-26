import { useId } from 'react';
import type { JSX } from 'react';

import styles from './OptionSwitch.module.css';

export function OptionSwitch(props: {
  name: string;
  line: string;
  on: boolean;
  set: (on: boolean) => void;
  disabled?: boolean | undefined;
}): JSX.Element {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-line`}
      className={styles.option}
      disabled={props.disabled}
      onClick={() => {
        props.set(!props.on);
      }}
    >
      <span className={styles.text}>
        <span className={styles.name} id={`${id}-name`}>
          {props.name}
        </span>
        <span className={styles.line} id={`${id}-line`}>
          {props.line}
        </span>
      </span>
      <span className={styles.track} aria-hidden="true" />
    </button>
  );
}
