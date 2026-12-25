import { type JSX, type ReactNode, useEffect, useState } from 'react';

import { useGameView } from '../../data/game';
import { LayDownSheet } from './LayDownSheet';
import { TableBody } from './TableScreen';

/** What the frame of a running game hands its table. */
export type TableProps = {
  handNumber: number;
  /** What the frame adds below the step line. */
  after: ReactNode;
};

/** The table of the milestone modes in a game on the server, with the sheet
 *  that lays down. */
export function MilestoneTable(props: TableProps): JSX.Element {
  const view = useGameView();
  const [sheetOpen, setSheetOpen] = useState(false);
  const canLayDown =
    view.step === 'play' && (!view.you.laidDown || view.you.takeBack !== undefined);

  // A sheet of a turn that ended must not come back in the next one.
  useEffect(() => {
    if (!canLayDown) {
      setSheetOpen(false);
    }
  }, [canLayDown]);

  return (
    <>
      <TableBody
        key={props.handNumber}
        onLayDown={() => {
          setSheetOpen(true);
        }}
        after={props.after}
      />
      {sheetOpen && canLayDown ? (
        <LayDownSheet
          onClose={() => {
            setSheetOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
