import { useCallback, useSyncExternalStore } from 'react';

const KEPT_FOR_MS = 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
const memory = new Map<string, string>();

const prefixOf = (playerId: string): string => `milestones.resign.${playerId}.`;

const dropListeners = new Set<() => void>();

function storedKeys(): string[] {
  try {
    return [...new Set([...Object.keys(localStorage), ...memory.keys()])];
  } catch {
    return [...memory.keys()];
  }
}

function read(key: string): string | null {
  const unstored = memory.get(key);
  if (unstored !== undefined) return unstored;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  memory.delete(key);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    if (value !== null) memory.set(key, value);
  }
}

function write(key: string, value: string | null): void {
  store(key, value);
  for (const listener of listeners) listener();
}

export function keepResign(playerId: string, gameId: string): void {
  write(prefixOf(playerId) + gameId, String(Date.now()));
}

export function dropResign(playerId: string, gameId: string): void {
  const key = prefixOf(playerId) + gameId;
  if (read(key) === null) return;
  write(key, null);
  for (const listener of dropListeners) listener();
}

export function onResignDropped(listener: () => void): () => void {
  dropListeners.add(listener);
  return () => {
    dropListeners.delete(listener);
  };
}

export function hasKeptResign(playerId: string, gameId: string): boolean {
  const key = prefixOf(playerId) + gameId;
  const at = read(key);
  if (at === null) return false;
  if (Date.now() - Number(at) < KEPT_FOR_MS) return true;
  store(key, null);
  return false;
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
