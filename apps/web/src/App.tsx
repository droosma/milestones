import { useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';

import { type Route, formatRoute, useRoute } from './router';
import { AccountProvider, createFakeAccountClient } from './data/account';
import { CardsScreen } from './screens/CardsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { MatchFoundScreen } from './screens/MatchFoundScreen';
import { ResultScreen } from './screens/ResultScreen';
import { SearchingScreen } from './screens/SearchingScreen';
import { TableScreen } from './screens/table/TableScreen';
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
  // The fake account until the accounts goal wires a real client.
  const account = useMemo(() => createFakeAccountClient(), []);
  // Marks the route the screen committed on the root element. The screenshot
  // script waits for this signal, so a route that never renders fails the run
  // instead of producing a stale PNG.
  useEffect(() => {
    document.documentElement.dataset.route = formatRoute(route);
  }, [route]);
  return (
    <AccountProvider client={account}>
      <AppFrame tabs={route.screen !== 'table'} activeTab={activeTab} onTabChange={setActiveTab}>
        {route.screen === 'home' ? (
          <HomeScreen />
        ) : route.screen === 'searching' ? (
          <SearchingScreen mode={route.mode} hold={route.hold} />
        ) : route.screen === 'table' ? (
          <TableScreen scene={route.scene} sheet={route.sheet} />
        ) : route.screen === 'result' ? (
          <ResultScreen scene={route.scene} />
        ) : route.screen === 'cards' ? (
          <CardsScreen />
        ) : route.screen === 'match' ? (
          <MatchFoundScreen mode={route.mode} />
        ) : (
          <h1>{SCREEN_TITLES[route.screen]}</h1>
        )}
      </AppFrame>
    </AccountProvider>
  );
}
