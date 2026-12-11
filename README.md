**English** · [简体中文](README.zh-CN.md)

# Cardsmith

A SillyTavern extension for writing your first character card. You answer a few questions about your story, the model you already use fills in the rest, and Cardsmith writes the card, checks it, saves it, and then playtests it for you.

[![CI](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml/badge.svg)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-e0841c)](LICENSE)
![SillyTavern 1.19.0+](https://img.shields.io/badge/SillyTavern-1.19.0%2B-3a2a1e)

## What it does

1. **Story Bible.** Ten short chapters, including Spark, Contract, World, Moment, Characters, Voice and Opening. Answer what you like. **Fill every blank** asks your model to draft the rest, and **Inspire me** gives you 3 to 10 variations of any answer. Answers the model wrote are tagged "AI draft" until you edit them.
2. **Brief.** A one-page plan for the card. Read it and fix anything that is wrong before the card is written.
3. **Card.** The description, personality, scenario, character's note, first message, example dialogue and a lorebook, in the language you wrote the Bible in.
4. **Checks.** Rules in code catch common mistakes. Most come with a one-click fix:
   - an opening that acts for the player;
   - a description of the player;
   - lorebook keywords nobody would type;
   - a first message far longer than the reply length you asked for.
5. **Save.** The character goes into SillyTavern with its lorebook attached.
6. **Health check.** Cardsmith plays four short scenes with the saved card, using your own model and preset: everyday talk, conflict, questions about the world, and a quiet player. It then checks the replies and tells you whether each problem comes from the card, from the model or preset, or from a setting. Card problems have an **Apply a fix** button. It takes one to three minutes. Your chat, persona and lorebooks are put back afterwards, even if the page is closed mid-run.

It uses the model you have connected in SillyTavern, and nothing is sent anywhere else.

## Install

**In SillyTavern:** open Extensions (the blocks icon), click **Install extension**, paste this address and press Install:

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

**With [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern):** open the toolbox and choose **10, Install or update Cardsmith**. This also works in mainland China. If there is no item 10, choose **2, Check for updates** first, then close the toolbox and open it again.

Then refresh the SillyTavern page and open the extensions menu (the magic wand next to the message box). Cardsmith is listed there.

## Requirements

- SillyTavern 1.19.0 or newer.
- A model connected under Chat Completion. It was tested with DeepSeek. Any model that can answer in JSON should work, but smaller models were not tested yet.
- Text Completion APIs can write cards, but the health check has not been tested with them.

## Good to know

- A clean health check means no problems showed up in these four scenes with your current model and preset. Models vary from run to run, so a rerun can turn up something new.
- The check plays the card in temporary chats under a neutral persona and turns off your global lorebooks while it runs. Use the Stop button on the screen if you need it back sooner.
- **New card** (at the top) clears the Story Bible for your next character. Cards you already saved stay in SillyTavern.
- Your Story Bible answers are also stored inside the saved card (`extensions.cardsmith`), so they travel with it if you share the card.

## For developers

```bash
npm test                                   # unit tests
ST_DIR=/path/to/SillyTavern npm run e2e    # end to end in a real SillyTavern with a fake model
```

The end-to-end test installs the extension the way the toolbox does (the files in `files.txt`), connects SillyTavern to `test/mock-llm.mjs`, and clicks through the whole flow. CI runs it on every push and weekly against SillyTavern 1.19.0 and the latest release.

`compat.js` is the only file that touches SillyTavern internals. If a SillyTavern update removes any of them, the health check stops with a message that names what is missing, and card writing keeps working.

## License

MIT
