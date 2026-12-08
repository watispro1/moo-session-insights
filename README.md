# Session Insights

A read-only session telemetry overlay for MooMoo.io, packaged as a `hook` mod for
[moomodding.io](https://moomodding.io). It wraps the page's WebSocket before the game
connects, decodes the msgpack frames the client already exchanges, and shows the numbers
the HUD spreads across the screen in one small panel: health, resources, kills, streak,
gold per minute, time survived, and a short damage/heal feed.

No gameplay changes, no automation, no input injection, no cheating. The mod only reads
frames and renders DOM. Session totals (kills, deaths, best streak, gold, lives) carry
across a reload; the current life never does. A low-health prompt, a session block and a
recent-lives list make the panel useful mid-fight, and the whole session can be copied out
as JSON.

```
+-- SESSION INSIGHTS - AJ ---------------- - x --+
| HP   [############--------]          76/100    |
| FOOD 100   WOOD 65   STONE 30   GOLD 120       |
| KILLS 2    STREAK x2   DEATHS 1                |
| GOLD/MIN 34   THIS LIFE 2m 10s   AGE 3         |
| SESSION  KILLS 14  DEATHS 3  K/D 4.7  BEST x5  |
| DAMAGE AND HEALS                               |
| -25 taken                              3s ago  |
| +31 dealt                              6s ago  |
| +8 healed                              9s ago  |
| RECENT LIVES                                   |
| 2m 30s  2 kills  340g               18s ago    |
| active | page msgpack        rx 412 tx 96      |
+------------------------------------------------+
  last hit: -25 (3s ago), hp 76 - 12/s taken
```

## What it tracks, and where the numbers come from

All values are decoded from the game's own server frames. The wire format was read from
the client the sandbox serves (`/assets/bundle.js`, modules `src/js/libs/io-client.js` and
`src/js/data/player.js`), not guessed:

| Frame | Meaning | Used for |
| --- | --- | --- |
| `["io-init", [socketId]]` | connection handshake | diagnostics |
| `["1", [sid]]` | `setupGame(yourSID)` | start of a life, self player id |
| `["2", [[id, sid, name, x, y, dir, health, maxHealth, scale, skinColor], isYou]]` | `addPlayer` | self name and starting health |
| `["9", ["food"\|"wood"\|"stone"\|"points", value, 1]]` | `updatePlayerValue` | resources; `points` is the HUD gold |
| `["9", ["kills", value, 1]]` | `updatePlayerValue` | kills, streak, session totals |
| `["h", [sid, health]]` | `updateHealth` | self health, damage taken, healing received, last hit |
| `["t", [x, y, value, 1]]` | `showText` | damage dealt (positive) and heals (negative) |
| `["11", []]` | you died | life summary, deaths, streak reset |
| `["15", [xp, maxXP, age]]` | `updateAge` | age |

Positions (`33`), objects, chats (`ch`), minimap pings and item counts are decoded but
deliberately not stored. The mod never records chat text and never keeps a player list.

## Install on moomodding.io

The mod is a normal `hook` project: `mod.json` has `"type": "hook"`, `"entry": "src/index.ts"`,
`"community": true`, `"status": "active"`.

### Option A - CLI

```bash
npm i -g moomodding          # provides `moo` and `moomodding`, v2.0.1 at the time of writing
moo login
git clone https://github.com/watispro1/moo-session-insights
cd moo-session-insights
npm install
npm run build                # produces dist/session-insights.js (the browser-ready bundle)
moo dev                      # watches the folder and syncs it to your cloud workspace
```

`moo dev` prints a sandbox/Studio link; open it and the loader runs hook mods at
document-start, before the game creates its socket. Publish a release with:

```bash
moo publish patch -m "Session Insights 1.2.0"
```

### Option B - Studio

1. Open <https://moomodding.io/studio> and create a new project of type `hook`.
2. Copy this repository's `src/` files (and `mod.json`) into the project, or paste the
   built single-file bundle into the project entry if the Studio compiler does not follow
   the multi-file TypeScript imports.
3. Save, then open the sandbox. The panel appears once the game socket opens.

If the Studio only accepts one entry file, run `npm run build` and replace the contents of
`src/index.ts` with `dist/session-insights.js`; it is self-contained and has no imports or
runtime dependencies.

## Hotkeys and settings

| Action | How |
| --- | --- |
| Show/hide the panel | `Alt+Shift+S` or the `x` button |
| One-line bar | `Alt+Shift+C` or the `min` / `full` button |
| Remove the mod | `Alt+Shift+U` or the `unload` link in the footer (reload to bring it back) |
| Reset the session totals | the `reset` link in the Session block |
| Copy the session as JSON | the `copy` link in the footer (console fallback) |
| Move | drag the header |
| Resize | drag the bottom-right corner |
| Collapse | the `-` button |
| Dismiss a life summary | its `close` button (it also hides itself after 15 s) |

Only those three `Alt+Shift` combos are intercepted, and only when the chat box is not
focused. The panel never takes keyboard focus, and its root is `pointer-events: none`, so
the game canvas outside the panel keeps receiving clicks.

Panel geometry, visibility and the one-line mode persist in `localStorage` under
`moo-session-insights:panel:v1`.

### Session persistence and the one-line bar

Session totals live under `moo-session-insights:session:v1`: lives, kills, deaths, best
streak and gold earned. The mod writes them about 0.4 s after a counter changes and
restores them on load, so a reload keeps your session score while the HUD's per-life
numbers start clean. A record older than 8 hours is ignored, so a session does not resume
days later. The current life, feed and last hit are never stored.

`Alt+Shift+C` (or the `min` button) collapses the panel to a single line: a health bar,
health, gold and streak. It stays that way across reloads, and expands back to the full
panel automatically when a **new** life starts after the one already on screen. The first
life after a page load does not expand it, so reloading mid-game keeps the bar you chose.

Up to 10 finished lives are stored alongside the totals under the same key, rendered as
"Recent lives" and included in the JSON copy. `reset` in the Session block clears the
stored totals and history immediately, while the life in progress keeps counting; `copy`
in the footer puts the session on the clipboard, or in the console when the browser
refuses clipboard access.

That is the only storage the mod touches: two namespaced keys, both readable in the
browser's storage inspector.

### Low health alert

At or below 35% health the panel border pulses and a red line appears above the HP bar:
`low hp - eat now (E)` while you have food, `low hp - no food` otherwise. The last-hit line
also reports damage per second over the previous 10 seconds. This is a prompt, not an
action: the mod never synthesises a keypress, a click or a game call.

## Build and test locally

```bash
npm install
npm run typecheck     # tsc --noEmit
npm test              # 40 unit tests (decoder, packets, reducer, session store, panel helpers)
npm run build         # dist/session-insights.js, ~71 KB unminified IIFE
npm run harness:build
npm run harness:serve # http://localhost:3000
```

The harness (`test/harness/`) installs a fake `WebSocket` before the built mod loads, then
drives it with msgpack frames encoded in the same `[type, args]` shape the game uses. It
can also emit a corrupt frame, a text frame, and close/reopen the socket, and it counts
clicks on the pretend canvas so click-through is visible.

It also checks the panel geometry. On load it drags the header and the resize grip with
synthetic pointer events, compares the rendered rectangle with the value written to
`localStorage`, and on the next load verifies the panel is restored at that position and
size. Results are printed under "Geometry checks"; the `run drag + resize test` button
repeats the drag and resize on demand, and `reset stored geometry and session` clears both
storage keys. The mod rewrites them shortly after a clear, so that button navigates to
`test/harness/reset.html`, which clears the keys on a page that does not load the mod and
then redirects back.

Dependencies are limited to msgpack (`@msgpack/msgpack`, used to encode test fixtures and
in the harness; the mod itself prefers the page's own `msgpack` global and falls back to
its own small decoder) and build tooling (esbuild, TypeScript, types). There are no runtime
npm dependencies, so the source can be compiled by the Studio without an install step.

## How it is put together

| File | Role |
| --- | --- |
| `src/msgpack.ts` | dependency-free msgpack decoder (fallback for the page global) |
| `src/decoder.ts` | pure frame decoder: ArrayBuffer/Uint8Array to `[type, args]`, page decoder first, guarded fallbacks, failure stats |
| `src/packets.ts` | pure mapping from verified wire types to semantic session events |
| `src/state.ts` | pure reducer, bounded feed and history, derived gold/min, damage per second and life duration |
| `src/session-store.ts` | session totals and life history persistence, validated on read |
| `src/ui.ts` | panel DOM, drag, resize, rendering, alert state, life summary, copy and reset |
| `src/ui-css.ts` | namespaced stylesheet and panel geometry limits |
| `src/ui-support.ts` | panel settings, localStorage persistence and formatting helpers |
| `src/index.ts` | WebSocket hook (constructor wrap, send tee, message listener), rendering loop, hotkeys, teardown |
| `test/` | unit tests and the browser harness |

Failure handling: every frame is decoded inside a guard; a bad frame increments a counter
shown in the footer and is dropped, never thrown. If the page's msgpack is missing or
broken, the internal decoder takes over. If the socket closes or the player respawns,
state resets per life while session totals stay. A duplicate spawn announcement does not
count as a second life. The feed is capped at five entries and no per-player or per-object
state is allocated.

## Known limitations

- **Hook timing matters.** `window.WebSocket` must be wrapped before the game constructs
  its socket. The loader's `document-start` hook type does this. If the mod is loaded late
  (document-end, or pasted after the game connected), it cannot retrofit the existing
  socket and the footer will stay on "waiting for socket".
- Self damage is observed through the server's `"h"` health broadcasts. If the server does
  not broadcast your own health in a given situation, the last-hit readout can miss a hit
  even though the HUD updates locally. This could not be checked in the live game (see
  below).
- Gold is the game's `points` resource. It resets each life (the client's `resetResources`
  zeroes it on spawn), so gold/min is a per-life figure.
- Kills come from the server's kill counter; team/alliance kills and AI kills are whatever
  the server reports.
- Positions, other players' health and objects are intentionally not tracked, so there is
  no radar, ESP, aim or automation of any kind.
- Text frames are not decoded. If the protocol ever moved away from msgpack, the panel
  would report decode failures instead of guessing.
- The low-health alert is visual only: no sound, and it is a prompt rather than an action.
  Clipboard access can be refused by the browser, in which case `copy` logs the JSON to
  the console instead.
- The panel is an overlay. The loader's own header comment states a platform rule of
  "zero visual DOM overlays on sandbox screens"; nothing in the loader enforces it, but a
  UI mod may be judged differently in the Community Gallery. Keep the unload hotkey in
  mind, and see `PLATFORM-REVIEW.md`.

## Security note

Mods on this platform run as ordinary page scripts: they share the game's origin, DOM,
storage and network access. This mod reads only WebSocket frames and its own
`localStorage` key. It does not read the game's account/ticket storage, does not make
network requests, does not eval code and does not touch other sites. Treat any mod you
install, including this one, as code with full access to the page.

## What was verified

- `npm run typecheck` passes; `npm test` passes 40/40; `npm run build` produces the bundle.
- The built mod was loaded in Chromium through the repo's harness on 2026-12-08. The panel
  rendered, decoded 19 frames, updated health/resources/gold/kills/deaths/age, showed the
  last-hit readout, the five-entry feed and the life summary, and recorded one outgoing
  frame (`tx 1`) plus the spawn request. Hide/show, persistence and the panel's click
  isolation were exercised there.
- The harness geometry check (synthetic `PointerEvent`s at the header and the resize grip)
  moved the panel by 40x20, resized it by 40x30, and the saved JSON matched the rendered
  rectangle (`52,416 288x306`). After a reload the panel came back at exactly that
  position and size, and the check passed again. Pointer capture is stubbed in the
  harness because synthetic pointers are never active, so a real mouse drag with capture
  was not exercised.
- Session persistence and the one-line bar were checked in the harness. With both storage
  keys cleared from a page that does not run the mod, a full scripted life wrote
  `{lives:2,kills:2,deaths:1,bestStreak:2,goldEarned:120}`; after a reload the session check
  read exactly those totals back before the first spawn frame, and the second life
  continued from them (`lives:4,kills:4,deaths:2`). Toggling `min` gave a 171x54 bar with the
  full body hidden, and a respawn expanded it back to the saved 328x306 panel.
- v1.2.0 was checked the same way on 2026-12-08, all seven harness checks passing. The
  Session block rendered `Kills 8 / Deaths 3 / K/D 2.7 / Best x2` with `480g`, Recent lives
  showed `6s 2 kills 120g 16s ago`, and a forced self `h` frame at 20 HP produced
  `low hp - eat now (E)` with the pulsing border and `- 8/s taken` on the last-hit line.
  The `reset` link and `resetSession()` both zeroed totals and history in state and in
  storage while the live life kept counting, and compact mode hid the alert and session
  block. The geometry-write check now captures the panel rectangle before the compact
  toggle can race it, which fixed a flaky FAIL in the harness itself.
- Not verified: the live sandbox (no MooModding login), the Studio compiler with this
  multi-file source, `moo dev`/`moo publish`, and how the real server's `"h"` broadcasts
  behave for the local player. See `PLATFORM-REVIEW.md` for the platform research and its
  verified/inferred split.

## License

MIT, copyright AJ. See [LICENSE](LICENSE).
