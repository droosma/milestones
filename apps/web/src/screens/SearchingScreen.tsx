import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { type ProfileId, getProfile } from '@milestones/engine';

import { MATCHING_CRITERIA_RULES, type Me, useAccount } from '../data/account';
import { navigate } from '../router';
import { Avatar } from '../ui/Avatar';
import { MODES } from './modes';
import styles from './SearchingScreen.module.css';

/** Seconds until the fake match is found, until real matchmaking exists. */
export const FAKE_MATCH_SECONDS = 4;

/** Seconds after which the design offers a game against a bot. */
export const BOT_OFFER_SECONDS = 90;

/** Formats the wait as m:ss, e.g. 2 as `0:02` and 65 as `1:05`. */
export function formatWaited(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** One row of the Matching-on panel, as in the criteria rows of
 *  docs/design/Searching.dc.html: the label, the state and the ink of the
 *  state. */
export type MatchingCriterion = {
  label: string;
  state: string;
  /** The ink of the state: gold while the skill window widens, green when a
   *  criterion matched, muted when it dropped or is still scheduled. */
  ink: 'gold' | 'matched' | 'muted';
};

/** The CSS class of the state ink of the design. */
const CRITERION_INK: Record<MatchingCriterion['ink'], string> = {
  gold: styles.inkGold!,
  matched: styles.inkMatched!,
  muted: styles.inkMuted!,
};

/** The four criteria rows of the Matching-on panel of Searching.dc.html,
 *  driven by the wait time and the fake thresholds of
 *  `MATCHING_CRITERIA_RULES`: the skill window widens with the wait, pace
 *  drops at 0:20 and region at 0:40, following DESIGN.md section 8. Real
 *  matchmaking replaces the rules and this derivation later. */
export function matchingCriteria(waited: number, me: Me): MatchingCriterion[] {
  const rules = MATCHING_CRITERIA_RULES;
  const steps = Math.floor(waited / rules.skillWindowStepSeconds);
  const skillWindow = rules.skillWindow + steps * rules.skillWindowStep;
  const paceDropped = waited >= rules.paceDroppedAt;
  const regionDropped = waited >= rules.regionDroppedAt;
  return [
    {
      label: `Skill · rating ${me.rating} ± ${skillWindow}`,
      state: 'Widening',
      ink: 'gold',
    },
    {
      label: `Reliability · ${me.reliability}`,
      state: 'Matched',
      ink: 'matched',
    },
    {
      label: `Pace · ${me.pace.toLowerCase()} turns`,
      state: paceDropped ? `Dropped at ${formatWaited(rules.paceDroppedAt)}` : 'Matched',
      ink: paceDropped ? 'muted' : 'matched',
    },
    {
      label: `Region · ${me.region}`,
      state: regionDropped
        ? `Dropped at ${formatWaited(rules.regionDroppedAt)}`
        : `Until ${formatWaited(rules.regionDroppedAt)}`,
      ink: 'muted',
    },
  ];
}

/** The searching screen of docs/design/Searching.dc.html: the mode name, the
 *  pulsing search indicator, the Matching-on panel, the time waited counting
 *  up each second and Cancel. After FAKE_MATCH_SECONDS the fake match is
 *  found and the screen opens Match. At BOT_OFFER_SECONDS the design offers a
 *  game against a bot; the bot is a later goal, so the button is disabled.
 *  `hold` keeps the screen searching, for screenshots and design review. */
export function SearchingScreen(props: { mode: ProfileId; hold?: boolean }): JSX.Element {
  const { mode, hold = false } = props;
  const account = useAccount();
  const me = account.me();
  const modeInfo = MODES[mode];
  const [waited, setWaited] = useState(0);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    const id = setInterval(() => {
      setWaited((seconds) => seconds + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (cancelled || hold || waited < FAKE_MATCH_SECONDS) {
      return;
    }
    navigate({ screen: 'match', mode });
  }, [waited, cancelled, hold, mode]);

  const botOffered = waited >= BOT_OFFER_SECONDS;

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <span className={styles.modeLabel}>
          {modeInfo.name} · {getProfile(mode).handSize}-card hand
        </span>
        <span className={styles.region}>{me.region}</span>
      </header>

      <section className={styles.search} aria-label="Searching for an opponent">
        <div className={styles.rings} aria-hidden="true">
          <span className={styles.ring} />
          <span className={styles.ringDelayed} />
          <span className={styles.disc} />
          <Avatar
            initials={me.initials}
            color={me.avatarColor}
            size={72}
            className={styles.avatar}
          />
        </div>
        <div className={styles.statusText}>
          <h1 className={styles.title}>Looking for an opponent</h1>
          <div className={styles.timer}>{formatWaited(waited)}</div>
        </div>
      </section>

      <section className={styles.criteria} aria-label="Matching on">
        <div className={styles.criteriaTitle}>Matching on</div>
        {matchingCriteria(waited, me).map((criterion, index) => (
          <div className={styles.criterionRow} key={index}>
            <span>{criterion.label}</span>
            <span className={`${styles.criterionState} ${CRITERION_INK[criterion.ink]}`}>
              {criterion.state}
            </span>
          </div>
        ))}
      </section>

      <div className={styles.actions}>
        <p className={styles.botHint}>
          No match after {formatWaited(BOT_OFFER_SECONDS)}? We&apos;ll offer a game against a bot.
        </p>
        {botOffered ? (
          <button type="button" className={styles.botButton} disabled>
            Play the bot
          </button>
        ) : null}
        <button
          type="button"
          className={styles.cancelButton}
          onClick={() => {
            setCancelled(true);
            navigate({ screen: 'home' });
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
