import { type JSX, useMemo } from 'react';

import { createFakeDozenClient } from '../../data/dozenScenes';
import { DozenTable } from './DozenTable';

export function DozenPreview({ scene }: { scene: string }): JSX.Element {
  const client = useMemo(() => createFakeDozenClient(scene), [scene]);
  return <DozenTable key={scene} client={client} />;
}
