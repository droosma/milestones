import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import './styles/tokens.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { createFakePlayerClient, createPlayerClient, PlayerProvider } from './data/player';

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root element #root not found in index.html');
}

// `npm run dev:fake` and the screenshots run without a server.
const playerClient =
  import.meta.env.MODE === 'fake' ? createFakePlayerClient() : createPlayerClient();

createRoot(rootElement).render(
  <StrictMode>
    <PlayerProvider client={playerClient}>
      <App />
    </PlayerProvider>
  </StrictMode>,
);
