import { createContext, useContext, useEffect, useState } from 'react';

export const NOTICE_AFTER_MS = 1000;
export const OPENING_AFTER_MS = 3000;
export const BACK_MS = 2000;

export const RESIGNS_LATER = 'Resigns when you are online';

export type NoticePhase = 'offline' | 'stopped' | 'back' | null;

export function useNoticePhase(offline: boolean, after: number): NoticePhase {
  const [phase, setPhase] = useState<NoticePhase>(null);
  useEffect(() => {
    if (!offline) {
      setPhase((current) => (current === 'offline' ? 'back' : current));
      return;
    }
    const timer = setTimeout(() => setPhase('offline'), after);
    return () => clearTimeout(timer);
  }, [offline, after]);
  useEffect(() => {
    if (phase !== 'back') return;
    const timer = setTimeout(() => setPhase(null), BACK_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  if (offline) return phase === 'back' ? null : phase;
  return phase === 'offline' ? 'back' : phase;
}

export type Notice = {
  phase: NoticePhase;
  resigning: boolean;
  retry(): void;
  undo(): void;
};

export const NoticeContext = createContext<Notice>({
  phase: null,
  resigning: false,
  retry: () => {},
  undo: () => {},
});

export function useOffline(): boolean {
  const { phase } = useContext(NoticeContext);
  return phase === 'offline' || phase === 'stopped';
}
