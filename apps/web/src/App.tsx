import { useEffect, useMemo } from 'react';
import type { JSX } from 'react';

import { type Route, formatRoute, navigate, useRoute } from './router';
import { AccountProvider, createFakeAccountClient } from './data/account';
import { BuddiesScreen } from './screens/BuddiesScreen';
import { CardsScreen } from './screens/CardsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { MatchFoundScreen } from './screens/MatchFoundScreen';
import { ProfileScreen } from './screens/ProfileScreen';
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

/** The route each tab opens: the tab bar navigates between the four screens. */
export const TAB_ROUTES: Record<TabId, Route> = {
  play: { screen: 'home' },
  games: { screen: 'games' },
  buddies: { screen: 'buddies', challenge: null },
  stats: { screen: 'profile' },
};

/** The tab a screen belongs to, so the tab bar highlights the current tab. */
const SCREEN_TABS: Partial<Record<Route['screen'], TabId>> = {
  home: 'play',
  games: 'games',
  buddies: 'buddies',
  profile: 'stats',
};

export function App(): JSX.Element {
  const route = useRoute();
  // The tab bar follows the route, so a deep link highlights its tab too.
  const activeTab = SCREEN_TABS[route.screen] ?? 'play';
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
      <AppFrame
        tabs={route.screen !== 'table'}
        activeTab={activeTab}
        onTabChange={(tab) => {
          navigate(TAB_ROUTES[tab]);
        }}
      >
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
        ) : route.screen === 'profile' ? (
          <ProfileScreen />
        ) : route.screen === 'buddies' ? (
          <BuddiesScreen challenge={route.challenge} />
        ) : (
          <h1>{SCREEN_TITLES[route.screen]}</h1>
        )}
      </AppFrame>
    </AccountProvider>
  );
}
