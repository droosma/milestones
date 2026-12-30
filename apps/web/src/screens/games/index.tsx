import type { GameId, ModeId, ProfileId } from '@milestones/engine';
import type { JSX, ReactNode, Ref } from 'react';

import type { TableView } from '../../data/game';
import type { PileTableView } from '../../data/pileGame';
import type { ServerGameClient } from '../../data/serverGame';
import type { SceneGame } from '../../gameRoutes';
import { MilestoneCards } from '../milestones/MilestoneCards';
import { MilestoneRunningTable } from '../milestones/MilestoneRunningTable';
import { NewGame } from '../NewGame';
import { PileCards } from '../pileup/PileCards';
import { PilePreview } from '../pileup/PilePreview';
import { PileRulesScreen } from '../pileup/PileRules';
import { PileRunningTable } from '../pileup/PileRunningTable';
import { MilestoneRulesScreen } from '../rules/MilestoneRules';

export type RunningTableProps = {
  client: ServerGameClient;
  view: TableView | PileTableView;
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
    Table: NewGame,
    Rules: NewGame,
    Cards: () => <></>,
  },
  stepup: {
    Table: NewGame,
    Rules: NewGame,
    Cards: () => <></>,
  },
};

export const PREVIEW_TABLES: Record<SceneGame, (props: { scene: string }) => JSX.Element> = {
  pileup: PilePreview,
};
