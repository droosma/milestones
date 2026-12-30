import type { GameId, ModeId, ProfileId } from '@milestones/engine';
import type { JSX, ReactNode, Ref } from 'react';

import type { DozenTableView } from '../../data/dozenGame';
import type { TableView } from '../../data/game';
import type { PileTableView } from '../../data/pileGame';
import type { ServerGameClient } from '../../data/serverGame';
import type { StepupTableView } from '../../data/stepupGame';
import type { SceneGame } from '../../gameRoutes';
import { DozenCards } from '../dozen/DozenCards';
import { DozenPreview } from '../dozen/DozenPreview';
import { DozenRulesScreen } from '../dozen/DozenRules';
import { DozenRunningTable } from '../dozen/DozenRunningTable';
import { MilestoneCards } from '../milestones/MilestoneCards';
import { MilestoneRunningTable } from '../milestones/MilestoneRunningTable';
import { PileCards } from '../pileup/PileCards';
import { PilePreview } from '../pileup/PilePreview';
import { PileRulesScreen } from '../pileup/PileRules';
import { PileRunningTable } from '../pileup/PileRunningTable';
import { MilestoneRulesScreen } from '../rules/MilestoneRules';
import { StepupCards } from '../stepup/StepupCards';
import { StepupPreview } from '../stepup/StepupPreview';
import { StepupRulesScreen } from '../stepup/StepupRules';
import { StepupRunningTable } from '../stepup/StepupRunningTable';

export type RunningTableProps = {
  client: ServerGameClient;
  view: TableView | PileTableView | DozenTableView | StepupTableView;
  tableRef: Ref<HTMLDivElement>;
  before: ReactNode;
  after: ReactNode;
};

type GameScreens = {
  Table: (props: RunningTableProps) => JSX.Element;
  Rules: (props: { mode: ModeId }) => JSX.Element;
  Cards: () => JSX.Element;
};

export const GAME_SCREENS: Record<GameId, GameScreens> = {
  milestones: {
    Table: MilestoneRunningTable,
    Rules: ({ mode }) => <MilestoneRulesScreen key={mode} mode={mode as ProfileId} />,
    Cards: MilestoneCards,
  },
  pileup: {
    Table: PileRunningTable,
    Rules: PileRulesScreen,
    Cards: PileCards,
  },
  dozen: {
    Table: DozenRunningTable,
    Rules: DozenRulesScreen,
    Cards: DozenCards,
  },
  stepup: {
    Table: StepupRunningTable,
    Rules: StepupRulesScreen,
    Cards: StepupCards,
  },
};

export const PREVIEW_TABLES: Record<SceneGame, (props: { scene: string }) => JSX.Element> = {
  pileup: PilePreview,
  dozen: DozenPreview,
  stepup: StepupPreview,
};
