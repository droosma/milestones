import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { type Route, formatRoute, useRoute } from './router';
import { CardsScreen } from './screens/CardsScreen';
import { AppFrame } from './ui/AppFrame';
import type { TabId } from './ui/TabBar';

/** Placeholder titles until each screen is built. The key is the screen, so a
 *  new screen without a title here is a type error. */
const SCREEN_TITLES: Record<Route['screen'], string> = {
  home: 'Milestones',
  searching: 'Searching',
  match: 'Match',
  table: 'Table',
  result: 'Result',
  cards: 'Cards',
  profile: 'Profile',
  buddies: 'Buddies',
  games: 'Games',
};

export function App(): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>('play');
  const route = useRoute();
  // Marks the route the screen committed on the root element. The screenshot
  // script waits for this signal, so a route that never renders fails the run
  // instead of producing a stale PNG.
  useEffect(() => {
    document.documentElement.dataset.route = formatRoute(route);
  }, [route]);
  return (
    <AppFrame tabs activeTab={activeTab} onTabChange={setActiveTab}>
      {route.screen === 'cards' ? <CardsScreen /> : <h1>{SCREEN_TITLES[route.screen]}</h1>}
    </AppFrame>
  );
}
