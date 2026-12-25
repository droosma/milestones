import { Component, type ReactNode } from 'react';

// The look of the other screen that offers one button.
import styles from '../screens/UnreachableScreen.module.css';

/** In place of the app when a screen throws, so that no page stays empty. The
 *  reload keeps the route, so a game goes on. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <div className={styles.screen}>
        <p className={styles.message} role="alert">
          Something went wrong.
        </p>
        <button
          type="button"
          className={styles.retry}
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}
