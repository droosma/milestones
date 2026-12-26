import type { JSX } from 'react';

import { COLORS, type Color, type Face, type Side, createDeck } from '@milestones/engine';

import { Card, cardLabel } from '../cards/Card';
import { ColorShape, SHAPE_NAME } from '../cards/Shapes';
import { PileRules } from './pileup/PileRules';
import styles from './CardsScreen.module.css';

/** One face of a deck, with the side it is seen from. */
type FaceEntry = { face: Face; side: Side };

const COLOR_NAME: Record<Color, string> = {
  amber: 'Amber',
  teal: 'Teal',
  violet: 'Violet',
  coral: 'Coral',
};

const SPECIAL_WIDTH = 96;

function shapeName(color: Color): string {
  const name = SHAPE_NAME[color];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function faceKey(entry: FaceEntry): string {
  const { face, side } = entry;
  switch (face.kind) {
    case 'number': {
      return `${side}:number:${face.color ?? 'any'}:${face.value}:${face.flip}`;
    }
    case 'wild': {
      return `${side}:wild:${face.color ?? 'any'}:${face.flip}`;
    }
    case 'block': {
      return `${side}:block`;
    }
  }
}

/** One card per distinct face of a deck, in deck order. A Flip card gives a
 *  color-side face and a wild-side face. */
function distinctFaces(deck: ReturnType<typeof createDeck>): FaceEntry[] {
  const seen = new Set<string>();
  const entries: FaceEntry[] = [];
  const add = (face: Face, side: Side): void => {
    const entry: FaceEntry = { face, side };
    const key = faceKey(entry);
    if (!seen.has(key)) {
      seen.add(key);
      entries.push(entry);
    }
  };
  for (const card of deck) {
    add(card.front, 'color');
    if (card.back !== null) {
      add(card.back, 'wild');
    }
  }
  return entries;
}

function CardRow(props: { entries: FaceEntry[] }): JSX.Element {
  return (
    <div className={styles.row}>
      {props.entries.map((entry) => (
        <Card key={`${entry.side}:${cardLabel(entry.face)}`} face={entry.face} side={entry.side} />
      ))}
    </div>
  );
}

function ColorGroup(props: { color: Color; entries: FaceEntry[] }): JSX.Element {
  return (
    <div className={styles.group}>
      <div className={styles.colorLabel}>
        <ColorShape color={props.color} size={18} />
        <span className={styles.colorName}>{COLOR_NAME[props.color]}</span>
        <span className={styles.shapeName}>{shapeName(props.color)}</span>
      </div>
      <CardRow entries={props.entries} />
    </div>
  );
}

/** The gallery of docs/design/Cards.dc.html: every distinct face of the
 *  Classic and the Flip deck, built from the engine decks themselves. */
export function CardsScreen(): JSX.Element {
  const classic = distinctFaces(createDeck('classic'));
  const flip = distinctFaces(createDeck('flip'));

  const classicWild = classic.find((entry) => entry.face.kind === 'wild');
  const classicBlock = classic.find((entry) => entry.face.kind === 'block');

  const colorSide = flip.filter((entry) => entry.side === 'color');
  const wildSide = flip.filter((entry) => entry.side === 'wild');

  return (
    <div className={styles.screen}>
      <header>
        <h1 className={styles.title}>Card faces</h1>
        <p className={styles.intro}>
          Every distinct face of the Classic and Flip decks, one card each. Each color has its own
          shape, so a card never relies on color alone. The gold badge marks a flip card.
        </p>
      </header>

      <section className={styles.section} aria-labelledby="classic-deck">
        <h2 className={styles.sectionTitle} id="classic-deck">
          Classic deck
        </h2>
        <p className={styles.note}>
          108 cards: numbers 1 to 12 in four colors, two of each, 8 Wilds and 4 Blocks.
        </p>
        {COLORS.map((color) => (
          <ColorGroup
            key={color}
            color={color}
            entries={classic.filter(
              (entry) => entry.face.kind === 'number' && entry.face.color === color,
            )}
          />
        ))}
        <div className={styles.group}>
          <div className={styles.specialRow}>
            {classicWild !== undefined && (
              <div className={styles.special}>
                <Card face={classicWild.face} width={SPECIAL_WIDTH} />
                <span className={styles.specialName}>Wild</span>
                <span className={styles.specialDesc}>
                  Any number, any color. A meld needs at least one number card.
                </span>
              </div>
            )}
            {classicBlock !== undefined && (
              <div className={styles.special}>
                <Card face={classicBlock.face} width={SPECIAL_WIDTH} />
                <span className={styles.specialName}>Block</span>
                <span className={styles.specialDesc}>Discard it to take another turn.</span>
              </div>
            )}
            <div className={styles.special}>
              <Card face={null} width={SPECIAL_WIDTH} />
              <span className={styles.specialName}>Card back</span>
              <span className={styles.specialDesc}>The milestone marker, in gold on ink navy.</span>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="flip-deck">
        <h2 className={styles.sectionTitle} id="flip-deck">
          Flip deck
        </h2>
        <p className={styles.note}>104 double-sided cards. The gold badge marks a flip card.</p>

        <h3 className={styles.sideTitle}>Color side</h3>
        {COLORS.map((color) => (
          <ColorGroup
            key={color}
            color={color}
            entries={colorSide.filter(
              (entry) =>
                (entry.face.kind === 'number' && entry.face.color === color) ||
                (entry.face.kind === 'wild' && entry.face.color === color),
            )}
          />
        ))}

        <h3 className={styles.sideTitle}>Wild side</h3>
        <div className={styles.group}>
          <span className={styles.sideNote}>Numbers: the number is fixed, you pick the color</span>
          <CardRow entries={wildSide.filter((entry) => entry.face.kind === 'number')} />
        </div>
        <div className={styles.group}>
          <span className={styles.sideNote}>Star: any number, any color</span>
          <CardRow entries={wildSide.filter((entry) => entry.face.kind === 'wild')} />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="pileup-deck">
        <h2 className={styles.sectionTitle} id="pileup-deck">
          Pile-up
        </h2>
        <PileRules />
      </section>
    </div>
  );
}
