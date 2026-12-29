import type { ProfileId } from '@milestones/engine';
import type { JSX } from 'react';

import { GameContext, type TableView } from '../../data/game';
import type { RunningTableProps } from '../games';
import { MilestoneTable, type TableProps } from '../table/MilestoneTable';
import { TableFrame } from '../table/TableScreen';

/** The table of each mode: the one place where the mode picks it. */
const TABLES: Record<ProfileId, (props: TableProps) => JSX.Element> = {
  express: MilestoneTable,
  flip: MilestoneTable,
  standard: MilestoneTable,
};

export function MilestoneRunningTable(props: RunningTableProps): JSX.Element {
  const view = props.view as TableView;
  const mode = view.mode as ProfileId;
  const Table = TABLES[mode];
  return (
    <GameContext.Provider value={props.client}>
      <TableFrame ref={props.tableRef} mode={mode}>
        {props.before}
        <Table handNumber={view.handNumber} after={props.after} />
      </TableFrame>
    </GameContext.Provider>
  );
}
