import type { JSX } from 'react';

import { useWaitingCount } from '../data/stats';
import styles from './TabBar.module.css';

export type TabId = 'play' | 'games' | 'friends' | 'stats';

const TABS: ReadonlyArray<{ id: TabId; label: string; icon: JSX.Element }> = [
  {
    id: 'play',
    label: 'Play',
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="4" y="6" width="10" height="14" rx="2" />
        <path d="M10 4 H18 a2 2 0 0 1 2 2 V16" />
      </svg>
    ),
  },
  {
    id: 'games',
    label: 'Games',
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5 V12 L15 14" />
      </svg>
    ),
  },
  {
    id: 'friends',
    label: 'Friends',
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20 a6.5 6.5 0 0 1 13 0" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M16 14 a5 5 0 0 1 5.5 5" />
      </svg>
    ),
  },
  {
    id: 'stats',
    label: 'Stats',
    icon: (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 20 V10 M10 20 V4 M16 20 V13 M22 20 H2" />
      </svg>
    ),
  },
];

export function TabBar(props: { active: TabId; onSelect: (tab: TabId) => void }): JSX.Element {
  const waiting = useWaitingCount();
  return (
    <nav aria-label="Main" className={styles.bar}>
      {TABS.map((tab) => {
        const active = tab.id === props.active;
        return (
          <button
            key={tab.id}
            type="button"
            className={active ? styles.active : styles.tab}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              props.onSelect(tab.id);
            }}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.id === 'games' && waiting > 0 && (
              <span className={styles.badge}>
                {waiting}
                <span className={styles.hidden}> waiting for you</span>
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
