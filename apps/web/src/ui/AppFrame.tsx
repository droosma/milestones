import type { JSX, ReactNode } from 'react';

import styles from './AppFrame.module.css';
import { TabBar } from './TabBar';
import type { TabId } from './TabBar';
import { useSizes } from './useSizes';

export function AppFrame(props: {
  children: ReactNode;
  tabs?: boolean;
  activeTab?: TabId;
  onTabChange?: (tab: TabId) => void;
}): JSX.Element {
  const { wide } = useSizes();
  const tabBar =
    props.tabs === true ? (
      <TabBar
        active={props.activeTab ?? 'play'}
        onSelect={(tab) => {
          props.onTabChange?.(tab);
        }}
      />
    ) : null;
  // At the top of a wide window, at the bottom of a phone. The order in the
  // page, and so of the keyboard focus, follows the eye.
  return (
    <div className={styles.frame}>
      {wide && tabBar}
      <main className={styles.content}>{props.children}</main>
      {!wide && tabBar}
    </div>
  );
}
