import { useState } from 'react';
import type { JSX, ReactNode } from 'react';

import styles from './AppFrame.module.css';
import { TabBar } from './TabBar';
import type { TabId } from './TabBar';

export function AppFrame(props: {
  children: ReactNode;
  tabs?: boolean;
  activeTab?: TabId;
}): JSX.Element {
  const [activeTab, setActiveTab] = useState<TabId>(props.activeTab ?? 'play');

  return (
    <div className={styles.frame}>
      <main className={styles.content}>{props.children}</main>
      {props.tabs === true ? <TabBar active={activeTab} onSelect={setActiveTab} /> : null}
    </div>
  );
}
