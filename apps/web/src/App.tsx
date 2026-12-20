import { useState } from 'react';
import type { JSX } from 'react';

import { AppFrame } from './ui/AppFrame';
import type { TabId } from './ui/TabBar';

export function App(): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>('play');
  return (
    <AppFrame tabs activeTab={activeTab} onTabChange={setActiveTab}>
      <h1>Milestones</h1>
    </AppFrame>
  );
}
