# Milestones web app: install and notifications

## Install on a phone

The site can be installed, so that it opens like an app, without the browser
bars:

- `public/manifest.webmanifest`: the name, the start page `/`, the standalone
  display, the color of the table (`--color-table`) and the icons.
- `public/icons/`: the mark of `src/ui/BrandMark.tsx` on the color of the table.
  `icon.svg` is the tab icon, `apple-touch-icon.png` the icon of iOS, and
  `icon-maskable-512.png` keeps the mark inside the safe zone, so a launcher can
  cut any shape. The PNGs are renders of `icon.svg`.
- `public/sw.js`: the service worker, for [notifications](#notifications). It has no `fetch` handler and uses no
  cache, so a new version shows after a normal reload, installed or not. It is
  there for notifications, and there is no offline play. `src/main.tsx`
  registers it in a production build only.

On Profile, `src/pwa/InstallOffer.tsx` shows:

| Browser                                                     | What shows                                                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| the installed app, or a page that saw `appinstalled`        | nothing                                                                                                                                              |
| Brave on Android                                            | "Brave can only add a shortcut that opens in Brave. To install the app, open this site in Chrome." With an offer, also the button **Add a shortcut** |
| offers to install (`beforeinstallprompt`)                   | the button **Install on this phone**                                                                                                                 |
| Safari, Chrome or another browser on an iPhone              | "To install: Share, then Add to Home Screen."                                                                                                        |
| another browser on Android without an offer                 | "To install: open the browser menu, then Install app or Add to Home screen."                                                                         |
| a browser inside another app, or a desktop without an offer | nothing                                                                                                                                              |

The first row that fits wins. Brave on Android has an open bug
([brave/brave-browser#56133](https://github.com/brave/brave-browser/issues/56133)):
it adds a home screen shortcut instead of a standalone app, also after an offer.
After a player closes the dialog of the browser, the offer is gone and the hint
for that browser shows.

`src/pwa/install.ts` keeps the offer of the browser from the start of the page,
because it comes before Profile is open.

**Continue with Google** leaves the site and comes back to `/`, inside the
scope of the manifest, so the installed app gets the answer. On an iPhone the
installed app does not share the sign-in of Safari: the player signs in once
more there.

## Notifications

`src/data/push.ts` holds the subscription of this browser, and
`src/screens/NotificationSetting.tsx` shows it on Friends and Stats, and once
after the player accepts a first friend. All of them on a screen share one
state, so a change in one shows in the others at once. The browser asks for permission only
after a tap on **Turn on notifications**.

| State     | Shows                                                                 |
| --------- | --------------------------------------------------------------------- |
| `hidden`  | nothing: no keys on the server, no push in the browser, no worker     |
| `iphone`  | on an iPhone that has not installed the site: how to install it first |
| `blocked` | how to allow notifications again                                      |
| `off`     | **Turn on notifications**                                             |
| `on`      | **Turn off notifications**, for this device only, and **Your turn**   |

A line above the button names what it covers. **Your turn** is a checkbox that is
on by default. It stays off for that player in this browser until they check it
again, and goes to the server with every subscription.

Sign out and account deletion end the subscription of the browser, and so does a
sign-in of another player. A sign-in of the same player sends it to the server
again.

`public/sw.js` shows each notification. A tap opens Milestones on My games,
where every request shows. It uses only a window that shows the app (path `/`),
and opens one when there is none. A notification of the same request replaces the
earlier one. The app closes those whose request no longer waits when it loads
the games, and the worker closes expired ones when the next one comes: a browser
allows no silent push to do it. A turn notification (`turn:<gameId>`) sounds
again when it replaces an earlier one, and is silent from 22:00 to 8:00 by the
clock of the device. Opening the game closes it. The news of a found opponent (`match:<gameId>`) stays
while the game is open and not yet seen. A relaxed game tells the server
when its page is hidden, so the player hears of the turn then too. The worker runs in a production build only, so
`npm run dev` offers no notifications.
