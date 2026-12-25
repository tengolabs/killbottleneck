# killBottleneck — notes for people and AI agents working in this repository

killBottleneck is a goal-map, project and task manager with an AI assistant, for teams and for
AI agents. One Docker container: PocketBase (Go, embedded SQLite, JS hooks) serves the React
web client, the REST API and the MCP server's backend.

## Layout

| Path | What it is |
| --- | --- |
| `server/pb_hooks/` | Server logic: PocketBase JS hooks (Goja runtime — no npm, no `async`, CommonJS `require`) |
| `server/pb_migrations/` | Versioned schema and data migrations; `--automigrate=0`, every change is a file here |
| `frontend/` | React + Vite web client (`src/`), i18n catalogs in `frontend/src/i18n/{cs,en}/` |
| `mcp/` | `killbottleneck-mcp` — local (stdio) MCP server that hands every request over to the instance's `/mcp`; the tools live in `server/pb_hooks/mcp-tools.js`, after a change there run `node mcp/gen-tools.mjs` |
| `tests/` | Regression suites (Node, `_harness.js`); most start a fresh instance from the Docker image |
| `scripts/` | Repository tooling (third-party license list, help index, …) |

Not in this repository: the Windows app ([tengolabs/killbottleneck-desktop](https://github.com/tengolabs/killbottleneck-desktop)),
the Android shell (ships through the store) and the sources of the documentation website
([killbottleneck.com](https://killbottleneck.com)). The help index `server/pb_hooks/napoveda-index.js`
is generated from those sources — do not edit it by hand.

## Run it

```bash
cp .env.example .env          # optional — defaults work
docker compose up -d --build  # http://localhost:8090
```

The first account to sign up becomes the instance admin; further people are invited from the
app (`/api/kb/invite`). `KB_*` variables are documented in `.env.example` and on the website
(Reference → Environment variables).

## Tests

```bash
docker build -t product-flowmap .                 # the image the suites run against
KB_TEST_IMAGE=product-flowmap node tests/<suite>.js   # one suite (KB_TEST_IMAGE is required)
```

Suites without Docker (`i18n-catalog`, `licence-soubory`, `en-first`, …) run straight away.
A suite must print `PASS n / FAIL m` through `_harness.js`; a new suite is picked up by the
full regression automatically.

## Conventions

- **Language: English.** Code, comments, log messages, identifiers, commit-facing files and
  anything a self-hoster reads are English. UI texts go through i18n in both `en` and `cs` at
  once; the fallback language of the app is English. Older code still contains Czech comments
  and identifiers — leave them unless you are rewriting that function anyway; the `en-first`
  test makes sure the amount does not grow.
- **Schema only through migrations** with a current unix timestamp in the file name.
- **Two paths into `users`** — self sign-up (record hook) and `/invite` (`$app.save`). What
  applies to accounts must be done on both.
- **No telemetry.** An instance never contacts the outside world on its own; the version check
  runs in the signed-in user's browser.
- Keep the anti-bloat rule from `CONTRIBUTING.md`: no new required settings, no new permanent
  main-navigation items.
- **Every layer closes the same way.** Anything that covers the page (a zone, a viewer, a phone
  panel, a sheet, a menu) registers `useLayer(open, close, options)` (`hooks/useLayer.js`) and
  gets Esc, the press beside it and the browser's back from one place — do not write your own
  `keydown` / `mousedown` listeners for closing. `components/ui/dialog.jsx` and the menus in
  `components/ui/` do it for every dialog, dropdown, popover and select. `lib/backLayers.js` keeps one history entry per open layer, wraps
  `history.pushState`/`replaceState` and listens to `popstate` before React Router (it relies on
  the router's `idx` in the history state — re-run `ui-zpet` and `desktop-e2e/zpet.js` after a
  router upgrade). Never push history entries without a user's click: Chrome and the Windows app
  skip such entries on back.

- **One look.** How buttons, fields, windows, menus, cards and the top bar look is written once, in
  `frontend/src/styles/tokens.css` (derived values: depth, glass, light behind the page, motion) and
  `frontend/src/styles/components.css` (the `kb-*` classes); `components/ui/*` only put those class names
  on the elements. New screens use `<Button>`, `.kb-card`, `.kb-bar`, `.kb-page` and the named small type
  sizes `text-2xs` / `text-3xs` / `text-4xs` (11 / 10 / 9 px) — not a bare `<button>` with its own colours,
  not `text-[11px]`. A skin's format does not grow: new values are derived from the tokens a skin already
  has. Motion goes through the `--motion-*` tokens only (they are zeroed by the system's "reduce motion"
  and under automation — every UI suite except `ui-motion` therefore runs WITHOUT motion; when you touch
  page changes, windows or anything that moves, run `ui-motion` and try the app by hand with motion on).
  A page change is a View Transition in `lib/KbRouter.jsx` in which only the old page is a picture; do not
  give an element a `view-transition-name` unless it is also taken out of the new state (see `.kb-panel`),
  or it stops taking clicks for the length of the change. A Tailwind `shadow-<colour>` no longer colours a
  shadow (the shadow scale maps to the look's `--elev-*` tokens) — write a coloured shadow out.

- **Touch and keyboard.** Where the main pointer is a finger a control on the main path takes at least 44 × 44 px:
  `kb-tap` grows the control, `kb-tap-area` grows only the area that takes the press (`styles/components.css`;
  with a mouse neither changes anything). Never hide an action behind hover alone — hide it only under
  `[@media(hover:hover)]:` and show it on focus too. An icon-only button needs just a `title`: the build
  (`frontend/babel-icon-label.js`) gives it the same text as `aria-label`. `hooks/useLayer.js` returns the focus to
  what opened a layer. `tests/ui-dotyk-fokus.js` measures all of it.

## Contributions and license

The code is MIT (`LICENSE`); the name and logo are not (`TRADEMARKS.md`). We do **not** merge
external pull requests — open an issue instead (`CONTRIBUTING.md`); security reports go to
`SECURITY.md`. Fork freely.
