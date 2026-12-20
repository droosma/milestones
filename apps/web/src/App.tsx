import type { JSX } from 'react';

import { AppFrame } from './ui/AppFrame';

export function App(): JSX.Element {
  return (
    <AppFrame tabs>
      <h1>Milestones</h1>
    </AppFrame>
  );
}
