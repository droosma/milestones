import { type DeckId, type ScoringTable } from './cards.js';
import { type MeldRequirement } from './melds.js';

export type ProfileId = 'standard' | 'express' | 'flip';

export type Milestone = { id: number; label: string; requirements: MeldRequirement[] };

export type GameProfile = {
  id: ProfileId;
  deck: DeckId;
  handSize: number;
  maxPlayers: number; // at least 2 play
  milestones: Milestone[];
  scoring: ScoringTable;
  turnSeconds: number; // live games; async deadlines are a server setting
};

// Scoring: 1 to 9 are 5 points, 10 to 12 are 10. Standard and Express: a Block
// is 15, a Wild is 25. Flip: a Star is 20, and the Flip deck has no Blocks.
const STANDARD_AND_EXPRESS_SCORING: ScoringTable = { low: 5, high: 10, wild: 25, block: 15 };
const FLIP_SCORING: ScoringTable = { low: 5, high: 10, wild: 20, block: 0 };

const STANDARD_MILESTONES: Milestone[] = [
  {
    id: 1,
    label: '2 sets of 3',
    requirements: [
      { kind: 'set', size: 3 },
      { kind: 'set', size: 3 },
    ],
  },
  {
    id: 2,
    label: '1 set of 3 + 1 run of 4',
    requirements: [
      { kind: 'set', size: 3 },
      { kind: 'run', size: 4 },
    ],
  },
  {
    id: 3,
    label: '1 set of 4 + 1 run of 4',
    requirements: [
      { kind: 'set', size: 4 },
      { kind: 'run', size: 4 },
    ],
  },
  { id: 4, label: '1 run of 7', requirements: [{ kind: 'run', size: 7 }] },
  { id: 5, label: '1 run of 8', requirements: [{ kind: 'run', size: 8 }] },
  { id: 6, label: '1 run of 9', requirements: [{ kind: 'run', size: 9 }] },
  {
    id: 7,
    label: '2 sets of 4',
    requirements: [
      { kind: 'set', size: 4 },
      { kind: 'set', size: 4 },
    ],
  },
  { id: 8, label: '7 cards of one color', requirements: [{ kind: 'color', size: 7 }] },
  {
    id: 9,
    label: '1 set of 5 + 1 set of 2',
    requirements: [
      { kind: 'set', size: 5 },
      { kind: 'set', size: 2 },
    ],
  },
  {
    id: 10,
    label: '1 set of 5 + 1 set of 3',
    requirements: [
      { kind: 'set', size: 5 },
      { kind: 'set', size: 3 },
    ],
  },
];

const EXPRESS_MILESTONES: Milestone[] = [
  { id: 1, label: '4 odd', requirements: [{ kind: 'odd', size: 4 }] },
  {
    id: 2,
    label: '2 sets of 2',
    requirements: [
      { kind: 'set', size: 2 },
      { kind: 'set', size: 2 },
    ],
  },
  { id: 3, label: '4 even', requirements: [{ kind: 'even', size: 4 }] },
  { id: 4, label: '1 run of 2 pairs', requirements: [{ kind: 'pairRun', size: 4 }] },
  { id: 5, label: '1 set of 3', requirements: [{ kind: 'set', size: 3 }] },
  { id: 6, label: '1 run of 4', requirements: [{ kind: 'run', size: 4 }] },
  { id: 7, label: '1 color run of 3', requirements: [{ kind: 'colorRun', size: 3 }] },
  { id: 8, label: '1 odd run of 4', requirements: [{ kind: 'oddRun', size: 4 }] },
  { id: 9, label: '1 even run of 4', requirements: [{ kind: 'evenRun', size: 4 }] },
  { id: 10, label: '4 of one color', requirements: [{ kind: 'color', size: 4 }] },
];

const FLIP_MILESTONES: Milestone[] = [
  {
    id: 1,
    label: '2 color runs of 2',
    requirements: [
      { kind: 'colorRun', size: 2 },
      { kind: 'colorRun', size: 2 },
    ],
  },
  {
    id: 2,
    label: '1 color run of 2 + 1 set of 2',
    requirements: [
      { kind: 'colorRun', size: 2 },
      { kind: 'set', size: 2 },
    ],
  },
  {
    id: 3,
    label: '1 color run of 2 + 1 set of 3',
    requirements: [
      { kind: 'colorRun', size: 2 },
      { kind: 'set', size: 3 },
    ],
  },
  {
    id: 4,
    label: '1 color run of 3 + 1 set of 2',
    requirements: [
      { kind: 'colorRun', size: 3 },
      { kind: 'set', size: 2 },
    ],
  },
  {
    id: 5,
    label: '1 color run of 4 + 1 set of 2',
    requirements: [
      { kind: 'colorRun', size: 4 },
      { kind: 'set', size: 2 },
    ],
  },
  {
    id: 6,
    label: '2 color runs of 3',
    requirements: [
      { kind: 'colorRun', size: 3 },
      { kind: 'colorRun', size: 3 },
    ],
  },
  {
    id: 7,
    label: '1 color run of 3 + 1 set of 3',
    requirements: [
      { kind: 'colorRun', size: 3 },
      { kind: 'set', size: 3 },
    ],
  },
  {
    id: 8,
    label: '1 color run of 5 + 1 set of 2',
    requirements: [
      { kind: 'colorRun', size: 5 },
      { kind: 'set', size: 2 },
    ],
  },
  {
    id: 9,
    label: '1 color run of 2 + 1 set of 4',
    requirements: [
      { kind: 'colorRun', size: 2 },
      { kind: 'set', size: 4 },
    ],
  },
  {
    id: 10,
    label: '1 color run of 3 + 2 sets of 2',
    requirements: [
      { kind: 'colorRun', size: 3 },
      { kind: 'set', size: 2 },
      { kind: 'set', size: 2 },
    ],
  },
];

/** The three game profiles, exactly as in DESIGN.md section 5. A mode is data,
 *  not code: adding a fourth mode later means adding a profile here. */
export const PROFILES: Record<ProfileId, GameProfile> = {
  standard: {
    id: 'standard',
    deck: 'classic',
    handSize: 10,
    maxPlayers: 6,
    milestones: STANDARD_MILESTONES,
    scoring: STANDARD_AND_EXPRESS_SCORING,
    turnSeconds: 60,
  },
  express: {
    id: 'express',
    deck: 'express',
    handSize: 5,
    maxPlayers: 3,
    milestones: EXPRESS_MILESTONES,
    scoring: STANDARD_AND_EXPRESS_SCORING,
    turnSeconds: 60,
  },
  flip: {
    id: 'flip',
    deck: 'flip',
    handSize: 10,
    maxPlayers: 6,
    milestones: FLIP_MILESTONES,
    scoring: FLIP_SCORING,
    turnSeconds: 60,
  },
};

export function getProfile(id: ProfileId): GameProfile {
  return PROFILES[id];
}
