import { useEffect, useMemo, useState } from 'react';
import type { JSX } from 'react';

import { gameOf } from '@milestones/engine';

import {
  type Route,
  formatRoute,
  isScenePreview,
  navigate,
  parseRoute,
  redirect,
  useRoute,
} from './router';
import { AccountProvider, createFakeAccountClient } from './data/account';
import { takeReturnRoute } from './data/friendLink';
import { type SignedInPlayer, usePlayer } from './data/player';
import { syncSubscription } from './data/push';
import { BuddiesScreen } from './screens/BuddiesScreen';
import { CardsScreen } from './screens/CardsScreen';
import { FriendLinkScreen } from './screens/FriendLinkScreen';
import { FriendsScreen } from './screens/FriendsScreen';
import { GameScreen } from './screens/GameScreen';
import { GamesScreen } from './screens/GamesScreen';
import { HomeScreen } from './screens/HomeScreen';
import { InvitedScreen } from './screens/InvitedScreen';
import { KeptResigns } from './screens/KeptResigns';
import { LoadingScreen } from './screens/LoadingScreen';
import { NameSheet } from './screens/NameSheet';
import { GAME_SCREENS, PREVIEW_TABLES } from './screens/games';
import { ProfileScreen } from './screens/ProfileScreen';
import { ResultScreen } from './screens/ResultScreen';
import { SearchScreen } from './screens/SearchScreen';
import searchStyles from './screens/SearchScreen.module.css';
import { SignInScreen } from './screens/SignInScreen';
import { TableScreen } from './screens/table/TableScreen';
import { UnreachableScreen } from './screens/UnreachableScreen';
import { AppFrame } from './ui/AppFrame';
import type { TabId } from './ui/TabBar';

/** How long the notice of a left search shows. */
export const LEFT_NOTICE_MS = 5000;

/** The screen a route opens. Every screen has its own branch, so a new route
 *  screen without a screen here is a type error. */
function screenFor(route: Route, player: SignedInPlayer, onLeft: () => void): JSX.Element {
  if (isScenePreview(route)) {
    const Preview = PREVIEW_TABLES[route.screen];
    return <Preview scene={route.scene} />;
  }
  switch (route.screen) {
    case 'home':
      return <HomeScreen />;
    case 'table':
      return <TableScreen scene={route.scene} sheet={route.sheet} />;
    case 'result':
      return <ResultScreen scene={route.scene} />;
    case 'cards': {
      if (route.mode === undefined) return <CardsScreen />;
      const { Rules } = GAME_SCREENS[gameOf(route.mode).id];
      return <Rules mode={route.mode} />;
    }
    case 'profile':
      return <ProfileScreen />;
    case 'buddies':
      return <BuddiesScreen challenge={route.challenge} />;
    case 'friends':
      return <FriendsScreen />;
    case 'friend':
      return <FriendLinkScreen key={route.code} code={route.code} />;
    case 'games':
      return <GamesScreen />;
    case 'search':
      return <SearchScreen mode={route.mode} race={route.race} onLeft={onLeft} />;
    case 'signin':
      // Only a signed-in player gets here, and is on the way to Home.
      return <></>;
    case 'game':
      // A link with words says first what the game is.
      if (route.words !== undefined) {
        return <InvitedScreen key={route.gameId} gameId={route.gameId} words={route.words} />;
      }
      // The key drops the state of the old game when a rematch opens the next.
      return (
        <GameScreen
          key={route.gameId}
          gameId={route.gameId}
          playerId={player.id}
          name={player.name}
        />
      );
  }
}

/** The route each tab opens: the tab bar navigates between the four screens. */
export const TAB_ROUTES: Record<TabId, Route> = {
  play: { screen: 'home' },
  games: { screen: 'games' },
  friends: { screen: 'friends' },
  stats: { screen: 'profile' },
};

/** The tab a screen belongs to, so the tab bar highlights the current tab. */
const SCREEN_TABS: Partial<Record<Route['screen'], TabId>> = {
  home: 'play',
  games: 'games',
  friends: 'friends',
  friend: 'friends',
  // The preview of the challenge, under the tab it grew from.
  buddies: 'friends',
  profile: 'stats',
};

export function App(): JSX.Element {
  const route = useRoute();
  // The tab bar follows the route, so a deep link highlights its tab too.
  const activeTab = SCREEN_TABS[route.screen] ?? 'play';
  const { state, reload, rename } = usePlayer();
  const signedIn = state.status === 'signed-in';
  const playerId = state.status === 'signed-in' ? state.player.id : null;
  useEffect(() => {
    if (playerId !== null) void syncSubscription(playerId);
  }, [playerId]);
  // A new player chooses a name before the first screen.
  const naming = state.status === 'signed-in' && !state.player.nameChosen;
  // Fake data for what has no server yet: buddies and invites.
  const account = useMemo(() => createFakeAccountClient(), []);
  // Marks the route the screen committed on the root element. The screenshot
  // script waits for this signal, so a route that never renders fails the run
  // instead of producing a stale PNG. The loading screen does not count.
  const loading = state.status === 'loading';
  useEffect(() => {
    if (!loading) {
      document.documentElement.dataset.route = formatRoute(route);
    }
  }, [route, loading]);
  // Nothing waits for a player who is signed out.
  const signedOut = state.status === 'signed-out';
  useEffect(() => {
    if (signedOut) {
      document.title = 'Milestones';
    }
  }, [signedOut]);
  // Says for a while that leaving the page ended the search.
  const [leftSearch, setLeftSearch] = useState(false);
  const searching = route.screen === 'search';
  useEffect(() => {
    if (searching) setLeftSearch(false);
  }, [searching]);
  useEffect(() => {
    if (!leftSearch) return;
    const timer = setTimeout(() => setLeftSearch(false), LEFT_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [leftSearch]);
  // Back to the friend link that the player signed in from.
  useEffect(() => {
    const hash = signedIn ? takeReturnRoute() : null;
    if (hash !== null) redirect(parseRoute(hash));
  }, [signedIn]);
  // A signed-in player has nothing to do on the sign-in route.
  const leaveSignIn = signedIn && route.screen === 'signin';
  useEffect(() => {
    if (leaveSignIn) {
      redirect({ screen: 'home' });
    }
  }, [leaveSignIn]);

  /** The screen of the route for a signed-in player; else what stands in. */
  const content = (): JSX.Element => {
    switch (state.status) {
      case 'loading':
        return <LoadingScreen />;
      case 'unreachable':
        return <UnreachableScreen onRetry={reload} />;
      case 'signed-out':
        // The route stays, so signing in leads back to it.
        return route.screen === 'signin' ? (
          <SignInScreen returnTo={route.returnTo} failed={route.failed} />
        ) : (
          <SignInScreen returnTo={formatRoute(route)} failed={false} />
        );
      case 'signed-in':
        // The route stays, so saving the name leads on to it.
        return state.player.nameChosen ? (
          screenFor(route, state.player, () => setLeftSearch(true))
        ) : (
          <NameSheet
            initial={state.player.name}
            hint="This is the name other players see."
            onSubmit={rename}
          />
        );
    }
  };
  return (
    <AccountProvider client={account}>
      <AppFrame
        tabs={
          signedIn &&
          !naming &&
          !isScenePreview(route) &&
          !['table', 'game', 'search'].includes(route.screen)
        }
        activeTab={activeTab}
        onTabChange={(tab) => {
          navigate(TAB_ROUTES[tab]);
        }}
      >
        {content()}
        {state.status === 'signed-in' && (
          <KeptResigns
            playerId={state.player.id}
            openGameId={route.screen === 'game' && route.words === undefined ? route.gameId : null}
          />
        )}
        {leftSearch && !searching && (
          <p className={searchStyles.notice} role="status">
            You left the page, so the search stopped.
          </p>
        )}
      </AppFrame>
    </AccountProvider>
  );
}
