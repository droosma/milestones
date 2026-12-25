import './zodConfig';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
// The font of the "Continue with Google" button.
import '@fontsource/roboto/500.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './styles/tokens.css';
import './styles/motion.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { createFakePlayerClient, createPlayerClient, PlayerProvider } from './data/player';
import { createFakeStatsClient, createStatsClient, StatsProvider } from './data/stats';
import { applyMotionSwitch } from './motion/preference';
import { registerServiceWorker } from './pwa/install';
import { parseRoute } from './router';
import { listenForTap } from './sound/speaker';
import { ErrorBoundary } from './ui/ErrorBoundary';

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root element #root not found in index.html');
}

// `npm run dev:fake` and the screenshots run without a server.
const playerClient =
  import.meta.env.MODE === 'fake'
    ? // A page opened on the sign-in route is signed out, so it shows the screen.
      createFakePlayerClient(parseRoute(window.location.hash).screen !== 'signin')
    : createPlayerClient();
const statsClient = import.meta.env.MODE === 'fake' ? createFakeStatsClient() : createStatsClient();

applyMotionSwitch();
listenForTap();
registerServiceWorker(import.meta.env.PROD);

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <PlayerProvider client={playerClient}>
        <StatsProvider client={statsClient}>
          <App />
        </StatsProvider>
      </PlayerProvider>
    </ErrorBoundary>
  </StrictMode>,
);
