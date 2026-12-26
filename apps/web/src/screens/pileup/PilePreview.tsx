import { type JSX, useMemo } from 'react';

import { createFakePileClient } from '../../data/pileScenes';
import { ResultView } from '../ResultScreen';
import { PileTable } from './PileTable';

export function PilePreview({ scene }: { scene: string }): JSX.Element {
  const client = useMemo(() => createFakePileClient(scene), [scene]);
  return client.result() === null ? (
    <PileTable key={scene} client={client} />
  ) : (
    <ResultView key={scene} client={client} />
  );
}
