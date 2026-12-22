**English** · [简体中文](README.zh-CN.md)

# Cardsmith

**Write a character card from one sentence, then watch it get playtested before you ever chat with it.**

A SillyTavern extension that also runs on its own. You answer a few questions about your story, the model you already use drafts the rest, and Cardsmith writes the card, checks it, saves it, and plays four test scenes with it. Then it tells you exactly what broke and fixes it with one click.

[![CI](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml/badge.svg)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/tag/Horace-Maxwell/SillyTavern-Cardsmith?label=release&color=e0841c)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/tags)
![SillyTavern 1.19.0+](https://img.shields.io/badge/SillyTavern-1.19.0%2B-3a2a1e)
[![License: MIT](https://img.shields.io/badge/license-MIT-555)](LICENSE)

![The whole flow, from one sentence to a playtested card (sped up)](docs/demo.gif)

> **Private by design.** Cardsmith only talks to the model you connected. No accounts, no servers, no telemetry. The one exception: the desktop app asks GitHub whether a newer version is out, once each time it opens.

## Install in 30 seconds

In SillyTavern, open **Extensions** (the blocks icon) → **Install extension**, paste this and press Install:

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

Refresh the page. Cardsmith is in the magic-wand menu next to the message box.

Using [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern)? New installs already include Cardsmith. On an older one, open the toolbox and pick **10, Install or update Cardsmith**. It works in mainland China too. No item 10? Choose **2, Check for updates** first, then reopen the toolbox.

### Download the app

Cardsmith also comes as a desktop app: no SillyTavern, no Node.js, nothing else to install. Get it from the [latest release](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest):

| Your computer | File |
| --- | --- |
| Mac with Apple Silicon (M1 or newer) | `Cardsmith_…_aarch64.dmg` |
| Mac with Intel | `Cardsmith_…_x64.dmg` |
| Windows | `Cardsmith_…_x64-setup.exe` (the `.msi` is the same app, for installing through company tools) |
| Linux: Ubuntu, Debian, Mint | `Cardsmith_…_amd64.deb` |
| Linux: other | `Cardsmith_…_amd64.AppImage` |

Press **Connect a model** at the top and connect any service, including ones on your own computer (Ollama, LM Studio) or your network. Cards and worlds are saved where you choose. The app tells you when a new version is out; if the update cannot download, get the new version from the [releases page](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases).

The app is not signed by Apple or Microsoft yet, so the first time you open it your computer asks you to confirm:

- **macOS:** open the .dmg and drag Cardsmith to Applications, then open it. When macOS says it cannot check the app, press **Done**. Open **System Settings → Privacy & Security**, scroll down to the message about Cardsmith and press **Open Anyway**, then confirm. You only do this once. If macOS instead says Cardsmith **is damaged and can't be opened**, the file is fine: macOS says this about some downloaded apps that Apple has not signed. Open **Terminal**, run `xattr -cr /Applications/Cardsmith.app`, and open Cardsmith again.
- **Windows:** when "Windows protected your PC" appears, press **More info**, then **Run anyway**.
- **Linux:** on Ubuntu 24.04 and newer, use the `.deb` (`sudo apt install ./Cardsmith_…_amd64.deb`); the AppImage needs `sudo apt install libfuse2t64` first. If the window opens blank (common with NVIDIA graphics), start Cardsmith from a terminal with `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the command, for example `WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Cardsmith_…_amd64.AppImage`.

Or try it in the browser, with nothing to install: [the web version](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/). It works with services that accept calls from web pages, such as DeepSeek, OpenRouter, SiliconFlow, Kimi and DashScope. For Zhipu, or a model on your own computer, use the desktop app. The web version forgets your key when you close the tab, unless you tick **Remember the key in this browser**.

### Or run it on its own

Cardsmith also works without SillyTavern open, as a page on your own computer. It needs [Node.js](https://nodejs.org) 18 or newer (SillyTavern needs it too, so you probably have it).

1. Download this repository (**Code → Download ZIP**, then unzip) or `git clone` it.
2. Double-click **Start Cardsmith.command** on macOS or **Start Cardsmith.bat** on Windows, or run `npm start` in the folder. Your browser opens Cardsmith.
3. Press **Connect a model** at the top. Pick DeepSeek, SiliconFlow, Kimi, DashScope, Zhipu, OpenRouter, OpenAI, Ollama, LM Studio or any OpenAI-compatible address, paste your key and press **Connect**. **Get a key** opens the page where the service makes one.

Everything works the same, except that the last step **downloads a PNG character card** with the lorebook inside instead of saving it, and the health check comes before it. Import it in SillyTavern's character list; the first time you open the character, say Yes when it offers to import the lorebook. The PNG also works in other apps that read character cards. The key stays in your browser and goes only to the address you entered.

The first time, macOS may refuse to open **Start Cardsmith.command** because it is from an unidentified developer. Press **Done**, open **System Settings → Privacy & Security**, scroll down to the message about it and press **Open Anyway**, then confirm. (On macOS 14 and older, right-clicking the file and choosing **Open** also works.) Or run `npm start` in the folder from Terminal.

### Or let your AI app use it (MCP)

Cardsmith is also an MCP server, so an AI app that supports MCP (Claude Desktop, Claude Code, Cursor, Cherry Studio and others) can write cards and worlds the Cardsmith way: the AI asks you a few Story Bible questions, writes with Cardsmith's own instructions, runs its checks, fixes what they find and saves the files SillyTavern imports. It needs [Node.js](https://nodejs.org) 18+ and this repository on your computer. Add it to your app's MCP settings:

```json
{ "mcpServers": { "cardsmith": { "command": "node", "args": ["/path/to/SillyTavern-Cardsmith/mcp/server.mjs"] } } }
```

On Windows, write the path with forward slashes, for example `"C:/Users/you/SillyTavern-Cardsmith/mcp/server.mjs"`: a single backslash breaks the JSON.

Then just say "make me a SillyTavern character with Cardsmith" (or a world). If your app lists MCP prompts, you can also pick "make-character" or "make-world" there. Tools: `story_bible_questions`, `writing_instructions`, `check_card`, `save_card_png`, `read_card_png`, `check_world`, `save_world_json`. Files go to your Downloads folder (set `CARDSMITH_OUT` to change it; the AI can only save inside that folder) and are never overwritten. The Story Bible answers are saved inside the card, so they travel with it. A card saved without a picture gets a plain cover in a colour of its own.

## Why not just write the card by hand?

| | By hand | With Cardsmith |
|---|---|---|
| Where to start | A blank description box | Ten short chapters of questions; answer only what you care about |
| Filling the gaps | You write every field | One press drafts the rest from your own answers |
| Classic mistakes (the opening speaks for you, the description describes *you*, lorebook keys nobody types) | Found after an hour of chatting | Caught by rules in code before you save, most with a one-click fix |
| Does it actually play well? | Chat with it and hope | Four automatic test scenes with **your** model and preset, then a report |
| Repeated catchphrases, cut-off replies, lore that never fires | Hard to notice, harder to trace | Named, quoted, linked to the exact turn, and labelled *card* or *settings* |
| Your chats and lorebooks during testing | n/a | Put back afterwards, even if you close the page mid-run |

## How it works

### 1. Story Bible: answer what you like, let the model fill the rest

![A chapter of the Story Bible, with ideas under one of its questions and the character taking shape beside it](docs/1-story-bible.png)

Ten chapters: Idea, How it plays, Setting, Scene, Backstory, Character, Voice, Relationships, Plot and Opening. Write one sentence, or start from an example, and press **Build the character**: you watch the ten chapters being answered, and the card beside the page fills in as they come. Then change what you like, right on the page. **Give me ideas** on any question offers 3 to 10 different takes on it, right under that question; **Suggestions** gives three short things to add to what you wrote. Whatever a suggestion replaces can be brought back with **Undo**. The strip across the top shows every step and how far each one is; the button at the bottom right is always the next step. You can give the character a picture at any time: press **Add a picture**, or drop one on the card. No name yet? The model proposes one with the first chapters, and offers more when you ask. Anything the model wrote is tagged *AI draft* until you edit it. The **中文** box at the top switches the whole interface to Chinese (it starts ticked when the browser's language is Chinese).

### 2. Brief, card and checks

![The card page: every step along the top, the written card with what the checks flagged, and how it will look in the chat](docs/2-card-and-checks.png)

Cardsmith first writes a one-page **brief** you can correct, then the **card**: description, personality, scenario, character's note, first message, example dialogue and a lorebook, in the language you wrote the Bible in. Rules in code then **check** it. In this example the first draft of the opening acted for the player, so it was rewritten automatically before you even saw it.

The card is written in pieces, and you watch them come in. If a call fails halfway, the finished pieces are kept and **Continue** goes on from the one that is missing. Changed an answer afterwards? The card page says which, and brings the card up to date when you want. Every rewrite, fix and removed entry can be undone.

### 3. Save, then the health check

![The health check report: problems grouped by cause, each with a fix](docs/3-health-check.png)

The card is saved to SillyTavern with its lorebook attached. Then Cardsmith plays four short scenes with it in temporary chats: **everyday talk, conflict, questions about the world, and a quiet player**. A judge reads every reply and the report sorts what it found:

- **Fix in your card.** Problems the card causes, each with an **Apply a fix** button.
- **Outside the card.** Problems from the model, preset or a setting, with the exact setting to change. Rewriting the card would not help, so Cardsmith does not pretend it would.
- Passed checks fold away, so a clean card reads as clean.

### 4. Read the evidence

![The playtest transcripts, with the lorebook entries that fired on each turn](docs/4-transcript.png)

Every finding links to the turn it came from. The transcripts show what you said, what the character replied, and which lorebook entries fired, so you can judge for yourself.

### 5. Or make a world

![A world written as a lorebook: an overview and rules that are always on, then places, powers and people](docs/5-world.png)

Switch the top of the panel from **Character card** to **World**. The World Bible has its own ten chapters: Idea, How it's told, Rules, Places, Powers, People, Past, Daily life, Player and Opening. Writing it from one sentence and **Give me ideas** work the same here. The last step writes a **lorebook**:

- An overview and the world's rules are **always on**. The rules sit close to the latest messages, so their costs still hold in long chats.
- Places, powers, people, customs, past events and plot threads are sent only when they come up in the chat. People don't pull in other entries, and the secret is held back for the first few messages.
- Checks in code flag ordinary keywords, Chinese keywords of one character, too many always-on entries, and entries that never name their subject (titles and keywords are not sent to the model).

Inside SillyTavern, **Save to SillyTavern** adds it to your lorebooks and **Turn it on for every chat** makes it an active world, so any character can use it. **Download as .json** gives a standard World Info file that SillyTavern and RisuAI import.

### 6. Or turn a book into a lorebook

Switch the top of the panel to **From a book** and choose a novel, setting book or wiki dump saved as a plain text file (.txt; old Chinese GBK files work too). Cardsmith:

- splits it into chapters by their headings (第三章, Chapter 3, 正文 第3章…) and reads it part by part with your model, saving progress after every part, so Stop, a closed window or a network error loses almost nothing;
- keeps a fact only when the passage it quotes really is in the book, and drops names the text never uses;
- merges the same person under different names, but never two people who share a form of address (少爷, 长老) or an office (宗主), and never a person with a place;
- writes one entry per person, place, faction, item and event, from facts across the whole book, plus an overview and the rules of the world, and opens it in the World step to review, check and save.

**Make a character card of someone in the book.** Once the lorebook is done, open **Character card** in the steps along the top, or press a name on the panel beside the page, and pick a person, the chapter after which your story opens, and who you play (someone new, or another person of the book). Cardsmith fills in the Story Bible from the notes on that person, and copies sample lines word for word from the text. Under each answer you see what the book says; answers the book does not back are marked "AI draft". Nothing told after the chosen chapter is sent, someone whose other identity is not out yet stays two people, and an answer that names somebody who only turns up later is dropped. If you want the character to keep a secret the book reveals later, tick that box: it goes into "Secret" only. Then write, check and playtest the card as usual; when the story opens where the reading ends, the card takes the book's own entries about its world along.

**Check it against the book.** In the World step, **Source** opens an entry beside the passages it was written from; click a sentence of the entry and the closest ones light up. The **Check names** page lists the names that were joined into one person, and people who may be the same, each with what the book says. Merge or split them, and only the entries this touches are written again; your edits to the others stay.

**See what it covers, and what reading again changes.** Once the lorebook is done, the **What was left out** page shows how much was noted in each chapter, chapters where nothing was, parts that could not be read, and what was found but has no entry, with a button to add one. When you open the lorebook after reading the book again, or after merging or splitting names, you get a list of the changes first, word by word: tick what you want, and undo it if you change your mind. Entries you edited are not ticked, and entries you added yourself are never touched.

**Try a message.** In the World step, type something a player might say and see which entries SillyTavern would send with it, which keyword brought each one in, and roughly how many tokens that costs. Nothing goes to the model. It also tells you whether SillyTavern's recursive scan is on: without it, naming a place does not bring in the people found there.

**Start at** lets you skip to the volume you want to play in, so a very long novel need not be read from the first chapter. **Read up to** stops at a chapter, so nothing after the point where your roleplay starts gets into the lorebook. Before it starts, the page shows which model will read the book and how many calls it will take. A wrong key or an empty balance stops it at once with the reason; a part the service refuses (a content filter) can be skipped. The book stays on your computer; only the part being read is sent to your model.

## FAQ

**Which models work?** Any model connected under Chat Completion that can answer in JSON. It is tested with DeepSeek. Smaller local models have not been tested yet; reports are welcome.

**How much does it cost?** Writing a card takes about 6 to 8 model calls. The health check takes about 20 and one to three minutes.

**Will it mess up my chats or settings?** No. The health check runs in temporary chats under a neutral persona and turns off your global lorebooks while it runs. Everything is put back afterwards, even if the page is closed mid-run. The Stop button gives it all back immediately.

**Does a clean report mean the card is perfect?** It means these four scenes went fine with your current model and preset. Models vary between runs, so a rerun can still find something.

**Can I edit the card afterwards?** Yes. Every field is a normal text box, and the card is an ordinary SillyTavern character. Your Story Bible answers are stored inside it (`extensions.cardsmith`), so they travel with the card if you share it.

**Can I write a second card?** Press **New card** under the card beside the page (on a phone, open **See the card so far** first). Cards you already saved stay in SillyTavern. The card and the world keep separate drafts, so switching between them loses nothing.

**Can I share the card or use it elsewhere?** Press **Download as PNG** after saving. You get a standard character card (V2) with the lorebook inside.

**What's different when it runs on its own?** The health check plays the scenes with SillyTavern's default prompt layout, so it does not see your own SillyTavern preset. Inside SillyTavern it tests with the preset you actually use.

## Requirements

- SillyTavern 1.19.0 or newer; or nothing, with the desktop app; or Node.js 18+ to run it from the source folder.
- A model connected under Chat Completion. Text Completion can write cards, but the health check has not been tested with it.

## For developers

Cardsmith is developed in the [`cardsmith/` folder of Easy-SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern/tree/main/cardsmith). This repo is an automatic copy of that folder, so open issues and pull requests there.

```bash
npm test                                   # unit tests
ST_DIR=/path/to/SillyTavern npm run e2e    # the whole flow in a real SillyTavern with a fake model
ST_DIR=/path/to/SillyTavern node test/shots.mjs   # regenerate the screenshots in docs/
npm start                                  # run it on its own
npm run e2e:standalone                     # the whole standalone flow with a fake model
npm run app                                # the desktop app in development (needs Rust)
npm run app:build                          # build the desktop app for this computer
```

The end-to-end test installs the extension the way users get it (the files in `files.txt`), connects SillyTavern to `test/mock-llm.mjs`, and clicks through everything. CI runs it on every push and weekly against SillyTavern 1.19.0 and the latest release. The screenshots use `test/demo-llm.mjs`, a fake model with hand-written replies.

`compat.js` is the only file that touches SillyTavern internals. On its own, `standalone/host.js` answers the same calls instead: settings in the browser, the model through `standalone/serve.mjs` (a small local server with no dependencies, so any API works without CORS trouble), saving as a PNG (`export.js`), and the playtest with a prompt built like SillyTavern's (`standalone/chat.js`). The desktop app (`src-tauri/`, Tauri 2) wraps the same page, copied with `scripts/copy-web.mjs` from `files.txt` and `standalone/`; there it calls the model from Rust (no CORS) and saves files with a save dialog. The web version is the same copy on GitHub Pages, calling the model straight from the browser. Pushing a `v*` tag builds the app for macOS, Windows and Linux into a draft release (`.github/workflows/release.yml`); self-update needs the repo secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. If an update removes one of them, the health check stops with a message naming what is missing, and card writing keeps working.

## License

MIT
