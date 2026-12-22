/** Screens that still run on made-up data: shown to developers, never on the real site. */
export const previewsEnabled = (): boolean => import.meta.env.DEV;
