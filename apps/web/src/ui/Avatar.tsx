import type { JSX } from 'react';

import styles from './Avatar.module.css';

/** The avatar sizes of the design files, docs/design/*. Every screen draws
 *  its avatar through `Avatar` at one of these sizes (issue #157). */
export type AvatarSize = 24 | 36 | 40 | 44 | 48 | 56 | 64 | 72;

/** The font size the design gives each avatar size. The design font sizes do
 *  not follow one ratio of the size, so the map holds each pair. */
const DESIGN_FONT_SIZE: Record<AvatarSize, number> = {
  24: 10,
  36: 13,
  40: 14,
  44: 15,
  48: 16,
  56: 20,
  64: 22,
  72: 24,
};

/** The avatar circle: the initials on the avatar colour. The size and the
 *  font size come from the props; the rest is the one shape of the design. */
export function Avatar(props: {
  initials: string;
  /** The avatar colour of the player, `PlayerCard.avatarColor`. */
  color: string;
  size: AvatarSize;
  /** Overrides the design font size of `size`: the table opponent strip shows
   *  36 px with 14 px, where Games.dc.html shows 36 px with 13 px. */
  fontSize?: number;
  /** Extra class for the placement inside the screen, such as the position
   *  of the avatar in the searching rings. */
  className?: string;
  /** Hides the avatar from assistive technology, as the opponent strip of
   *  the table does: the strip names the opponent in its section label. */
  ariaHidden?: boolean;
}): JSX.Element {
  return (
    <div
      className={
        props.className === undefined ? styles.avatar : `${styles.avatar} ${props.className}`
      }
      style={{
        width: props.size,
        height: props.size,
        backgroundColor: props.color,
        fontSize: props.fontSize ?? DESIGN_FONT_SIZE[props.size],
      }}
      aria-hidden={props.ariaHidden === true ? 'true' : undefined}
    >
      {props.initials}
    </div>
  );
}
