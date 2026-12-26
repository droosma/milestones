import { type JSX, useMemo } from 'react';

import { createFakePileClient } from '../../data/pileScenes';
import { PileTable } from './PileTable';

export function PilePreview({ scene }: { scene: string }): JSX.Element {
  const client = useMemo(() => createFakePileClient(scene), [scene]);
  return <PileTable key={scene} client={client} />;
}
