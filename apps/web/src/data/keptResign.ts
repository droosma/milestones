import { useCallback, useSyncExternalStore } from 'react';

const KEPT_FOR_MS = 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
const memory = new Map<string, string>();

const prefixOf = (playerId: string): string => `milestones.resign.${playerId}.`;

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage);
  } catch {
    return [...memory.keys()];
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
  for (const listener of listeners) listener();
}

export function keepResign(playerId: string, gameId: string): void {
  write(prefixOf(playerId) + gameId, String(Date.now()));
}

export function dropResign(playerId: string, gameId: string): void {
  const key = prefixOf(playerId) + gameId;
  if (read(key) !== null) write(key, null);
}

export function hasKeptResign(playerId: string, gameId: string): boolean {
  const at = read(prefixOf(playerId) + gameId);
  return at !== null && Date.now() - Number(at) < KEPT_FOR_MS;
}

export function keptResigns(playerId: string): string[] {
  const prefix = prefixOf(playerId);
  return storedKeys()
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    .filter((gameId) => hasKeptResign(playerId, gameId))
    .sort();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useKeptResigns(playerId: string): string[] {
  const snapshot = useCallback(() => keptResigns(playerId).join(' '), [playerId]);
  const ids = useSyncExternalStore(subscribe, snapshot);
  return ids === '' ? [] : ids.split(' ');
}
