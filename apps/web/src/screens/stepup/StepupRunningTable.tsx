import type { JSX } from 'react';

import type { RunningTableProps } from '../games';
import { StepupTable } from './StepupTable';

export function StepupRunningTable(props: RunningTableProps): JSX.Element {
  return (
    <StepupTable
      ref={props.tableRef}
      client={props.client.stepup()!}
      before={props.before}
      after={props.after}
    />
  );
}
