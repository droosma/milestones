import type { JSX, ReactNode } from 'react';

import styles from './AppFrame.module.css';
import { TabBar } from './TabBar';
import type { TabId } from './TabBar';

export function AppFrame(props: {
  children: ReactNode;
  tabs?: boolean;
  activeTab?: TabId;
  onTabChange?: (tab: TabId) => void;
}): JSX.Element {
  return (
    <div className={styles.frame}>
      <main className={styles.content}>{props.children}</main>
      {props.tabs === true ? (
        <TabBar
          active={props.activeTab ?? 'play'}
          onSelect={(tab) => {
            props.onTabChange?.(tab);
          }}
        />
      ) : null}
    </div>
  );
}
