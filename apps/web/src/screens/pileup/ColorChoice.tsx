import type { JSX } from 'react';

import { COLORS, type Color } from '@milestones/engine';

import { ColorShape, SHAPE_NAME } from '../../cards/Shapes';
import dialog from '../../ui/Dialog.module.css';
import { useSheetFocus } from '../../ui/useSheetFocus';
import styles from './PileTable.module.css';

export const COLOR_NAME: Record<Color, string> = {
  amber: 'Amber',
  teal: 'Teal',
  violet: 'Violet',
  coral: 'Coral',
};

export function ColorChoice(props: {
  onChoose: (color: Color) => void;
  onCancel: () => void;
}): JSX.Element {
  const { ref, onKeyDown } = useSheetFocus(props.onCancel);
  return (
    <div className={`${styles.overlay} ${dialog.overlay}`}>
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Choose a color"
        className={`${styles.sheet} ${dialog.sheet}`}
        onKeyDown={onKeyDown}
      >
        <h2 className={styles.sheetTitle}>Choose a color</h2>
        <div className={styles.colors}>
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={styles.colorButton}
              aria-label={`${COLOR_NAME[color]}, ${SHAPE_NAME[color]}`}
              onClick={() => {
                props.onChoose(color);
              }}
            >
              <span aria-hidden="true">
                <ColorShape color={color} size={32} />
              </span>
              {COLOR_NAME[color]}
            </button>
          ))}
        </div>
        <div className={dialog.footer}>
          <button type="button" className={styles.button} onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}
