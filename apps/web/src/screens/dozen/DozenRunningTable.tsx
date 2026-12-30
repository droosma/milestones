import type { JSX } from 'react';

import type { RunningTableProps } from '../games';
import { DozenTable } from './DozenTable';

export function DozenRunningTable(props: RunningTableProps): JSX.Element {
  return (
    <DozenTable
      ref={props.tableRef}
      client={props.client.dozen()!}
      before={props.before}
      after={props.after}
    />
  );
}
