import type { JSX } from 'react';

import { Avatar, type AvatarSize } from './Avatar';
import styles from './BotAvatar.module.css';

/** The avatar colour of the bot, its own on every screen. */
const BOT_COLOR = 'var(--color-bot)';

/** The avatar of the bot: its initial on its own colour, with a small mark of
 *  a robot head that names it a bot. */
export function BotAvatar(props: { size: AvatarSize; initial?: string }): JSX.Element {
  return (
    <span className={styles.bot}>
      <Avatar initials={props.initial ?? 'M'} color={BOT_COLOR} size={props.size} ariaHidden />
      <span className={styles.mark} role="img" aria-label="Bot">
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 9 H19 V19 H5 Z M12 9 V4 M9 14 H9.1 M15 14 H15.1" />
        </svg>
      </span>
    </span>
  );
}
