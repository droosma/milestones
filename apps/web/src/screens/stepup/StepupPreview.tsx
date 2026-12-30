import { type JSX, useMemo } from 'react';

import { createFakeStepupClient } from '../../data/stepupScenes';
import { StepupTable } from './StepupTable';

export function StepupPreview({ scene }: { scene: string }): JSX.Element {
  const client = useMemo(() => createFakeStepupClient(scene), [scene]);
  return <StepupTable key={scene} client={client} />;
}
