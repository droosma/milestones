import type { JSX } from 'react';

import type { RunningTableProps } from '../games';
import { PileTable } from './PileTable';

export function PileRunningTable(props: RunningTableProps): JSX.Element {
  return (
    <PileTable
      ref={props.tableRef}
      client={props.client.pileUp()!}
      before={props.before}
      after={props.after}
    />
  );
}
