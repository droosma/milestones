// Motion, celebration and sound are decoration: when one fails, the page shows
// the new state without it.

/** Runs `decoration`. When it throws, `undo` takes away what it left behind. */
export function guarded(decoration: () => void, undo?: () => void): void {
  try {
    decoration();
  } catch (error) {
    console.warn('Left out a motion or a sound', error);
    undo?.();
  }
}
