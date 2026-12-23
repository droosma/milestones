import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import { BrandMark } from '../ui/BrandMark';

/** A shorter wait shows no text, so that a normal load does not flash it. */
const TEXT_AFTER_MS = 1000;

/** Shown until the server says who the player is. Its classes are in
 *  styles/boot.css, which index.html links. */
export function LoadingScreen(): JSX.Element {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true);
    }, TEXT_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="boot">
      <div className="boot-mark">
        <BrandMark size={64} />
      </div>
      <h1 className="boot-name">Milestones</h1>
      <p className="boot-status" role="status">
        {slow ? 'Loading…' : ''}
      </p>
    </div>
  );
}
