# Development

Cardsmith is plain JavaScript modules without a build step. It lives in the [`cardsmith/` folder of Easy-SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern/tree/main/cardsmith); a workflow copies that folder to [SillyTavern-Cardsmith](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith), so please open issues and pull requests in Easy-SillyTavern.

## Commands

```bash
npm test                                          # unit tests
npm run e2e:standalone                            # the standalone version in a browser, with a fake model
ST_DIR=/path/to/SillyTavern npm run e2e           # the extension in a real SillyTavern, with a fake model
npm start                                         # run it from this folder
npm run app                                       # the desktop app in development (needs Rust)
npm run app:build                                 # build the desktop app for this computer
node test/pictures.mjs                            # the pictures in docs/
ST_DIR=/path/to/SillyTavern node test/shots.mjs   # the recording in docs/demo.gif
```

The SillyTavern test installs the extension the way users get it (the files in `files.txt`), connects it to `test/mock-llm.mjs` and goes through everything. CI runs it on every push, and weekly against SillyTavern 1.19.0 and the latest release.

## How it fits together

| Part | Role |
| --- | --- |
| `index.js`, `ui.js`, `face.js`, `*-view.js` | The interface |
| `chapters.js`, `card.js`, `world.js`, `cast.js`, `book.js` | Questions, prompts, and reading what the model answers |
| `checks.js`, `playtest.js` | The checks and the health check |
| `i18n.js` | Every text of the interface, in English and Chinese |
| `compat.js` | The only file that touches SillyTavern's internals |
| `standalone/` | The same page without SillyTavern |
| `src-tauri/` | The desktop app (Tauri 2) |
| `mcp/` | The MCP server |

Without SillyTavern, `standalone/host.js` answers the calls `compat.js` would make: settings stay in the browser, saving becomes a PNG download (`export.js`), and the health check uses a prompt built like SillyTavern's (`standalone/chat.js`). How the model is reached depends on where the page runs:

- **From the source folder:** through `standalone/serve.mjs`, a small local server without dependencies, so the browser's cross-origin rules do not get in the way.
- **Desktop app:** from Rust. Files are saved with a save dialog.
- **Web version:** straight from the browser, from GitHub Pages.

`scripts/copy-web.mjs` copies the files for the last two from `files.txt` and `standalone/`. If a SillyTavern update removes something the health check needs, it stops with a message naming what is missing, and writing cards keeps working.

## Releases

A `cardsmith-v*` tag in Easy-SillyTavern becomes a `v*` tag in SillyTavern-Cardsmith. There, `release.yml` builds the app for macOS, Windows and Linux into a draft release, and `pages.yml` publishes the web version. Self-update needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
