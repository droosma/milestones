import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { chooseTestPlayer, devSignInOffered } from '../data/api';
import { saveReturnRoute } from '../data/friendLink';
import { usePlayer } from '../data/player';
import { BrandMark } from '../ui/BrandMark';
import styles from './SignInScreen.module.css';

const TEST_PLAYERS = ['Ana', 'Ben'];

/** What a signed-out player sees on every route. `returnTo` is the hash route
 *  that the server opens after the sign-in; `failed` shows that the last
 *  attempt did not work. */
export function SignInScreen(props: { returnTo: string; failed: boolean }): JSX.Element {
  const { reload } = usePlayer();
  const [dev, setDev] = useState(false);

  // A friend link holds a code that still works, so the server never gets it.
  const secret = props.returnTo.startsWith('#/friend/');

  useEffect(() => {
    // A production build has no test players: it could not send their name.
    if (!import.meta.env.DEV) return;
    let mounted = true;
    void devSignInOffered().then((offered) => {
      if (mounted) setDev(offered);
    });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className={styles.screen}>
      <div className={styles.brand}>
        <BrandMark size={64} />
        <h1 className={styles.brandName}>Milestones</h1>
        <p className={styles.tagline}>
          A card game for 2 to 6 players: race the others through a list of milestones.
        </p>
      </div>
      <div className={styles.actions}>
        {props.failed && (
          <p className={styles.error} role="alert">
            Sign-in did not work. Try again.
          </p>
        )}
        {/* A link, not a button: the server answers with a redirect to Google. */}
        <a
          className={styles.google}
          href={`/api/auth/google/start?returnTo=${encodeURIComponent(secret ? '#/' : props.returnTo)}`}
          onClick={() => {
            if (secret) saveReturnRoute(props.returnTo);
          }}
        >
          <GoogleLogo />
          Continue with Google
        </a>
        {import.meta.env.DEV &&
          dev &&
          TEST_PLAYERS.map((name) => (
            <button
              key={name}
              type="button"
              className={styles.testPlayer}
              onClick={() => {
                chooseTestPlayer(name);
                reload();
              }}
            >
              Play as {name}
            </button>
          ))}
        <a className={styles.privacy} href="/privacy.html">
          Privacy
        </a>
      </div>
    </div>
  );
}

/** Google's "G", unaltered, as its branding guidelines require. */
function GoogleLogo(): JSX.Element {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="var(--color-google-red)"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="var(--color-google-blue)"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="var(--color-google-yellow)"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="var(--color-google-green)"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
