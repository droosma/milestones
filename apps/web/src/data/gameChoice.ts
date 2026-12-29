// The game chosen last and the version chosen last of each game, stored on this
// device only. With a storage that is blocked, the choice holds until a reload.

import { useState } from 'react';

import { z } from 'zod';

const KEY = 'milestones.gameChoice';

const Stored = z.object({ game: z.string(), versions: z.record(z.string(), z.string()) });
type Stored = z.infer<typeof Stored>;

let unstored: Stored | null = null;

function read(): Stored {
  try {
    if (unstored !== null) return unstored;
    return Stored.parse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return unstored ?? { game: '', versions: {} };
  }
}

function write(stored: Stored): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
    unstored = null;
  } catch {
    unstored = stored;
  }
}

type Choosable<V extends string> = { id: string; versions: readonly { id: V }[] };

export type GameChoice<V extends string> = {
  game: string;
  version: V;
  openGame: (game: string) => void;
  chooseVersion: (version: V) => void;
};

/** The first game and its first version are chosen until the player chooses. */
export function useGameChoice<V extends string>(games: readonly Choosable<V>[]): GameChoice<V> {
  const [stored, setStored] = useState(read);
  const game = games.find(({ id }) => id === stored.game) ?? games[0]!;
  const version =
    game.versions.find(({ id }) => id === stored.versions[game.id]) ?? game.versions[0]!;
  const keep = (next: Stored): void => {
    write(next);
    setStored(next);
  };
  return {
    game: game.id,
    version: version.id,
    openGame: (id) => {
      keep({ ...stored, game: id });
    },
    chooseVersion: (id) => {
      keep({ game: game.id, versions: { ...stored.versions, [game.id]: id } });
    },
  };
}
