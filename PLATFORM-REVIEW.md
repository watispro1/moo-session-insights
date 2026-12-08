# moomodding.io platform review

A factual review of the moomodding.io modding platform, written while building this mod.
Everything marked **verified** was fetched or executed on 2026-12-08 and is quoted or
derived from the artefact named. Everything marked **inferred** is a conclusion from those
artefacts that I could not execute without an account.

## 1. What the platform is

**Verified.** moomodding.io is a launcher and mod IDE around a MooMoo.io server, not a game
engine of its own. The public pages are the launcher (`/`), the editor (`/studio`), the
gallery (`/mods`) and docs (`/docs`). The sandbox game at
`https://sandbox.moomodding.io/?server=1:1` is the ordinary MooMoo.io HTML client: it loads
`/libs/jquery-3.2.1.min.js`, `/msgpack.min.js`, `/assets/bundle.js`, the account script and
`/js/core/modLoader.js`, and it sets `window.isSandbox`, `window.inSandbox` and
`window.__mooForceSandbox`. It gets its server list from `/serverData` and from
`window.MOOMODDING_SERVERS` (for example `wss://s1.moomodding.io`, Frankfurt, and a Render
host for Virginia).

**Verified.** `/docs` is a 301 to `http://moomodding.io/docs/`, which answers **403** to a
non-browser fetch. That matches the observation that the docs are effectively unreachable
for tooling. In practice the reliable documentation is the loader source, the CLI package
and the client bundle.

**Verified.** The client bundle is not minified-obfuscated. It begins with:

```
/**
 * MooModding.io - Deobfuscated Readable Client Bundle
 * Author: MooModding Core Team
 */
```

which makes the client itself the best available protocol documentation.

## 2. The three mod types

`moo init` writes `type` into `mod.json`, and the loader branches on it.

**Verified** from `dist/commands/init.js` in `moomodding@2.0.1`:

```js
const modConfig = {
  name: modName, slug: cleanSlug, type: modType, version: "1.0.0",
  entry: entryPoint, community: isCommunity,
  description: "...", status: "active",
};
```

`entry` is `src/index.html` for `html_replacement`, otherwise `src/index.ts`. The scaffold
also writes `.mooignore` (node_modules, .git, .vscode, .idea, dist, build, *.log, .env,
.DS_Store) and a README.

| Type | What the loader does (**verified** in `modLoader.js`) | When it is the right choice |
| --- | --- | --- |
| `hook` | Runs the compiled script in page context; default runtime `document-start`, injection happens immediately, before `bundle.js` (which is loaded with `defer`). | Instrumenting or extending the existing client. This is what Session Insights uses. It is the only type that reliably runs before the game's WebSocket exists. |
| `bundle_replacement` | Installs a `MutationObserver` that marks and removes `script[src*="bundle.js"]` and `script[src*="assets/index-"]`, including ones already in the DOM, so the vanilla bundle never executes. Optional `custom_html`. Default runtime `document-end`. | Shipping a complete client replacement. This is what the legacy gallery mods do. |
| `html_replacement` | Injects `custom_html` by replacing `document.body.innerHTML` and re-creating its scripts; also copies the custom HTML's styles/links into `head`. Only the first matching mod in the chain wins. Supports multi-file chunks with per-chunk `runtime`. | A custom UI/client written as HTML, without the vanilla bundle. |

All three run as **plain page scripts**; there is no iframe, worker or permission boundary.

## 3. How the loader injects and orders mods

**Verified** from `https://moomodding.io/js/core/modLoader.js` (15,435 bytes):

- The chain is read from `window.__mooActiveModChain__` first, then
  `sessionStorage["__moo_active_mod_chain__"]`. If neither is present, a single mod is read
  from `sessionStorage["__moo_active_dev_mod__"]` or `["__moo_paste_mod__"]`.
- CSS from every mod's `css`/`custom_css` is concatenated into one `<style id="moomod-custom-styles">`.
- `bundle_replacement` installs the bundle blocker only when the sandbox is not already
  serving custom HTML (`!window.__mooServerCustomHtmlRendered`).
- `html_replacement`/`bundle_replacement` `custom_html` is applied client-side as a fallback;
  the first mod with HTML wins.
- Each mod's `code`/`compiled_js` is injected as a `<script>` with `textContent` (page
  context, not a module and not a blob), so `window` is the game's window.
- Ordering: `document-start` mods run immediately, in chain order; `document-end` and all
  `bundle_replacement` mods run after DOMContentLoaded. `hook` defaults to document-start.
- Multi-file `html_replacement` can encode chunks as
  `/* === MOOMOD_CHUNK_START {...} === */ ... /* === MOOMOD_CHUNK_END === */`, each with its
  own `document-start`/`document-end` runtime.
- Older published mods may carry a `/* === MOOMOD_EARLY_SCRIPTS_START === */` block that
  the loader lifts into a document-start `hook` shim.
- **Encrypted/vault projects are skipped**: if the payload starts with `{"v":`, `{"iv":` or
  contains `"ct":`, the loader logs "encrypted vault format" and tells the user to open
  `/studio`, unlock the project and press Save once to compile.
- The loader's header comment states "Rule 6: Zero visual DOM overlays on sandbox screens.
  Pure background execution." Nothing in the code enforces it, but it is the platform's
  stated intent and is relevant to any UI mod.

**Inferred.** Because the loader injects the string as an inline script, the mod is not
subject to module resolution or CSP nonces, and any error it throws is an ordinary page
error. A mod cannot be sandboxed from the game by the platform.

## 4. What the CLI does

**Verified** by unpacking `moomodding@2.0.1` (binaries `moo` and `moomodding`, Node >= 18,
dependencies only `chokidar`, `commander`, `picocolors`):

| Command | Behaviour |
| --- | --- |
| `moo login` / `whoami` / `logout` | Stores a token and user in `~/.moomodding/config.json`; `MOOMODDING_TOKEN` and `MOOMODDING_API_URL` override it. |
| `moo init [dir] [--community] [-t type] [-d description]` | Writes `mod.json`, `src/index.ts` or `src/index.html`, `.mooignore`, `README.md`. |
| `moo dev` | `chokidar` watcher with a 300 ms debounce that calls the same code as `moo push` on every save. Ignores node_modules, .git, .vscode, .idea, dist, build, logs, `.env*`, `.DS_Store`. |
| `moo push` / `pull` | Scans the folder (honouring `.mooignore` plus built-in ignores, including lockfiles), POSTs `files` as text to `/api/developer/mods/sync`, prints `play_url`. Refuses payloads over 15 MB. |
| `moo publish [patch\|minor\|major\|x.y.z] [-m message]` | Bumps semver, requires confirmation, POSTs name/slug/version/changelog/description/type/entry/readme/files to `/api/developer/mods/publish`, then writes the new version and `community: true` back to `mod.json`. |
| `moo clone @author/slug` | Downloads a personal or community project. |
| `moo community search\|install\|uninstall\|fork\|installed` | Talks to `/api/developer/community/...`; requires auth (public call returns **401** with the Turkish message "Yetkisiz erişim"). |
| `moo deps`, `list`, `settings`, `manage` | Requirements and cloud project management. |

**Verified.** The CLI contains no compiler: no TypeScript, esbuild, rollup or Babel
dependency, and no transpile step in `push`/`publish`. It uploads source text.

**Inferred (strong).** Compilation to the `compiled_js` the loader injects therefore
happens server-side in the Studio/cloud pipeline, which matches the loader's vault message
("open /studio ... press Save once to compile"). This is important when a project has
multiple TypeScript files: the CLI cannot check that the cloud compiler resolves them.

## 5. What the SDK does and does not give you

**Verified.** `dist/sdk.d.ts` exposes `MooModding` with `version`, `hats`, `accessories`,
`weapons`, `projectiles`, `groups`, `items`, `config`, `aiTypes` and lookup helpers
(`getHatById`, `getItemByName`, `getWeaponById`, ...). The sandbox loads it from
`https://cdn.jsdelivr.net/npm/moomodding@latest/dist/moo.umd.js`, and the client's
`store.js` reads `window.MooModding.hats`/`.accessories`.

This is **game data**: item and weapon definitions, prices, damage values, projectile
stats, hat effects, config constants. It is useful for naming an item id from the wire (for
example `"14"` item counts) or validating a hat price.

It is **not** a gameplay or network API. There is no `getPlayer()`, no health or resource
getter, no event bus, no send/receive helper, and no way to observe the socket. For live
state you must do what this mod does: hook the page yourself. The SDK's own type comment
says it was verified against "MooMoo.io client (v1.8.2) & authoritative server protocol",
which is a data-schema claim, not an API claim.

## 6. Publishing and the gallery

**Verified.** `https://moomodding.io/api/mods` returns four legacy entries:

| slug | name | author | type | run-at | target versions |
| --- | --- | --- | --- | --- | --- |
| `blackout` | Blackout | blaky | bundle-replacement | document-end | 1.6.9 - 1.7.6 |
| `toolatenow` | Toolatenow | Bl4cky | bundle-replacement | document-end | 1.6.9 - 1.7.6 |
| `wealthy_s_ware` | X Ware | Wealthy#0001 | bundle-replacement | document-end | 1.6.9 |
| `xv4` | xv4 | x-z3r0 | ws-hook | document-start | 1.6.9 |

All four have `has_header: true`, and the `blackout` file starts with a Tampermonkey-style
`// ==UserScript==` block containing `@run-at document-end`, `@type bundle-replacement` and
`@target-versions`. Their descriptions advertise full client replacements, auto-heal,
radar and "combat suite" features. In other words the visible gallery is dominated by the
userscript era and by complete client replacements, not by small hook mods.

The current Community Gallery is a separate API (`/api/developer/community/...`) used by
`moo publish` and `moo community`. It requires a token; no public listing was reachable
without one (**verified** 401), so the number and quality of current community releases
could not be reviewed.

**Inferred.** Publishing flow as experienced by a user: `moo publish` bumps the version,
uploads the scanned files, and the gallery page serves a release page with the author,
status and README. Install/fork is a server-side copy of files into another project.

## 7. The wire protocol (the seam this mod uses)

**Verified** from the readable bundle (`src/js/libs/io-client.js`, `src/js/data/player.js`,
`src/js/main.js`):

- Sockets are created with `new window.WebSocket(address)`, `binaryType = "arraybuffer"`,
  and the first `message` listener does `msgpack.decode(new Uint8Array(message.data))`.
- Server frames are `[type, argsArray]`, where `type` is a short string. The client maps
  single letters to internal names (`"0" -> "pp"`, `"1" -> "ad"`, `"2" -> "an"`,
  `"3" -> "st"`, `"4" -> "sa"`, `"5" -> "us"`, `"6" -> "ch"`, ..., `"A" -> "id"`,
  `"B" -> "d"`, `"M" -> "sp"`, `"O" -> "h"`) and calls `events[type].apply(undefined, data)`.
- Client frames use the inverse map (`c` equip/buy, `F` hit, `K` lockHit/lockDir, `D` aim,
  `H` upgrade, `z` select, `P` decide, `Q` kick, `b` join, `L` create, `N` quit, `9` move,
  `0` ping, `6` chat, `M` spawn, `e` rmd) and are sent as `msgpack.encode([type, data])`.
- The readable bundle even contains the shared player module with the server-side sends, so
  payload shapes are confirmable: `server.send(this.id, "9", "kills", doer.kills, 1)`,
  `server.send(this.id, "9", config.resourceTypes[type], value, 1)`,
  `server.send(players[i].id, "h", this.sid, Math.round(this.health))`,
  `server.send(doer.id, "t", x, y, Math.round(-amount), 1)`,
  `server.send(this.id, "11")`, and `config.resourceTypes = ["wood", "food", "stone", "points"]`.
- Consequence: a document-start hook can wrap `window.WebSocket`, tee both directions and
  decode frames with the page's own msgpack global, which is exactly what Session Insights
  does. No obfuscated mod was deobfuscated or reused to establish this.

## 8. Constraints, risks and rough edges

**Verified.**

- **Full page privileges.** Mods run inline in the game page with the game's origin. They
  can read and write DOM, wrap any global, read `localStorage`/`sessionStorage` and send
  requests as the player. When the player is signed in, the sandbox writes the game ticket to
  `sessionStorage["moo_game_ticket"]` (and exposes `window.MOOMODDING_TICKET`), so a
  malicious mod could read it. Session Insights deliberately does not.
- **No isolation or permission model.** The loader's only safety checks are the idempotency
  guard (`window.__mooModLoaderLoaded`) and the encrypted-vault skip.
- **Encrypted vault projects exist but are opaque to tooling.** The loader recognises
  `{"v":...}`/`{"iv":...}`/`"ct":...` payloads and refuses to run them; the CLI contains no
  crypto code. (**Inferred:** encryption/decryption lives in the Studio client and requires
  unlocking there; nothing in the published packages documents the format.)
- **Docs are hard to reach** (301 then 403 to non-browser fetchers).
- **Gallery is legacy-heavy** (four userscripts, three full bundle replacements).
- **Turkish API errors** (`"Yetkisiz erişim"` for 401) suggest a mixed-language backend and
  that error strings are not a stable contract.
- **The client is delivered readable**, so client-side anti-cheat or secrecy is not a
  property of this platform. Moderation of what a mod actually does is a social/ToS
  question, not a technical control; I could not verify any enforcement.
- **The loader's Rule 6 comment** ("zero visual DOM overlays") is in tension with UI mods.
  There is no code check, but a gallery reviewer may apply it.

**Inferred.**

- The 15 MB publish limit and file-scan rules mean a mod is shipped as text; large assets
  need `custom_html`/CSS rather than binary payloads.
- Version targeting from the userscript era (`@target-versions`) is metadata on legacy
  entries; the current `mod.json` schema has no equivalent field, so a hook mod targets
  whatever client the sandbox currently serves (the bundle URL is versioned with `?v=`).
- Because a mod can replace `window.WebSocket` before the game runs, socket-level mods are
  both the intended extension seam and the easiest place to build a cheat. The platform
  offers no technical distinction between the two.

## 9. What this review did not establish

- How the Community Gallery looks or how many hook mods it currently contains (needs an
  account).
- Whether the Studio compiler handles a multi-file TypeScript project (needs an account).
- What moderation rules are enforced for UI overlays or telemetry mods.
- Whether `moo publish` validates that the entry compiles before listing a release.
- How the live server's `"h"` broadcasts behave for the local player in every situation.

Each of those is listed in the README as something the owner should check in the sandbox.
