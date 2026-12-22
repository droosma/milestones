import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';

import type { ProfileId } from '@milestones/engine';

import { useAccount } from '../data/account';
import { createGame, loadName, saveName } from '../data/friendGame';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { MODES, MODE_ORDER } from './modes';
import { NameSheet } from './NameSheet';
import styles from './HomeScreen.module.css';

/** The home screen of docs/design/Home.dc.html: the signed-in player, the
 *  mode picker, the async-games banner and the two ways to start a game. */
export function HomeScreen(): JSX.Element {
  const account = useAccount();
  const me = account.me();
  const asyncGames = account.asyncGames();
  const yourTurn = asyncGames.filter((game) => game.yourTurn).length;
  // The design mock of Home.dc.html opens with Express selected.
  const [selectedId, setSelectedId] = useState<ProfileId>('express');
  const selected = MODES[selectedId];
  const [askingName, setAskingName] = useState(false);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  // A player who left Home while the game was created stays where they are.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const playFriend = async (name: string): Promise<void> => {
    setCreating(true);
    setFailed(false);
    const gameId = await createGame(selectedId, name);
    if (!mounted.current) {
      return;
    }
    if (gameId === null) {
      setCreating(false);
      setFailed(true);
      return;
    }
    navigate({ screen: 'game', gameId });
  };

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--color-gold)"
            strokeWidth="1.8"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7 21 V10 A5 5 0 0 1 17 10 V21 Z" />
            <path d="M4 21 H20" />
            <path d="M10 13 H14" />
          </svg>
          <h1 className={styles.brandName}>Milestones</h1>
        </div>
        <Avatar initials={me.initials} color={me.avatarColor} size={44} />
      </header>

      <section className={styles.playerCard}>
        <div className={styles.playerTop}>
          <div>
            <div className={styles.welcome}>Welcome back</div>
            <div className={styles.playerName}>{me.name}</div>
          </div>
          <div className={styles.reliability}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 L20 6 V12 C20 16.5 16.5 20 12 21 C7.5 20 4 16.5 4 12 V6 Z" />
              <path d="M8.5 12 L11 14.5 L15.5 9.5" />
            </svg>
            Reliable · {me.reliability}
          </div>
        </div>
        <div className={styles.stats}>
          <div className={styles.stat}>
            <div className={styles.statLabel}>Rating</div>
            <div className={styles.statValue}>{me.rating}</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statLabel}>Won</div>
            <div className={styles.statValue}>{me.winRate}%</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statLabel}>Streak</div>
            <div className={styles.statValue}>{me.streak}</div>
          </div>
        </div>
      </section>

      <section className={styles.modes} aria-label="Choose a mode">
        <h2 className={styles.modesTitle}>Choose a mode</h2>
        {MODE_ORDER.map((id) => {
          const mode = MODES[id];
          const isSelected = id === selectedId;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isSelected}
              className={isSelected ? styles.modeSelected : styles.mode}
              onClick={() => {
                setSelectedId(id);
              }}
            >
              <span className={isSelected ? styles.modeIconActive : styles.modeIcon}>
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
                  <path d={mode.icon} />
                </svg>
              </span>
              <span className={styles.modeText}>
                <span className={styles.modeName}>{mode.name}</span>
                <span className={styles.modeDescription}>{mode.description}</span>
              </span>
              <span className={styles.modeLength}>{mode.typicalLength}</span>
            </button>
          );
        })}
      </section>

      <button
        type="button"
        className={styles.banner}
        onClick={() => {
          navigate({ screen: 'games' });
        }}
      >
        <span className={styles.bannerCount}>{yourTurn}</span>
        <span className={styles.bannerText}>
          Your turn in {yourTurn} of {asyncGames.length} async games
        </span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--color-text-muted)"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M9 6 L15 12 L9 18" />
        </svg>
      </button>

      <div className={styles.actions}>
        <div className={styles.startRow}>
          <button
            type="button"
            className={styles.findButton}
            onClick={() => {
              navigate({ screen: 'searching', mode: selectedId, hold: false });
            }}
          >
            Find {selected.name} opponent
          </button>
          <button
            type="button"
            className={styles.friendButton}
            disabled={creating}
            onClick={() => {
              const name = loadName();
              if (name === null) {
                setAskingName(true);
              } else {
                void playFriend(name);
              }
            }}
          >
            Play a friend
          </button>
        </div>
        {failed && (
          <p className={styles.error} role="alert">
            Could not create the game. Try again.
          </p>
        )}
        <button
          type="button"
          className={styles.challengeButton}
          onClick={() => {
            navigate({ screen: 'buddies', challenge: null });
          }}
        >
          Challenge a buddy
        </button>
      </div>

      {askingName && (
        <NameSheet
          onSubmit={(name) => {
            saveName(name);
            setAskingName(false);
            void playFriend(name);
          }}
          onClose={() => {
            setAskingName(false);
          }}
        />
      )}
    </div>
  );
}
