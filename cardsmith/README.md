<p align="right"><b>English</b> | <a href="README.zh-CN.md">简体中文</a></p>

# Cardsmith

Write SillyTavern character cards and lorebooks with the model you already use, and test them before you chat.

[Try it in the browser](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/) | [Install](#install) | [Download the app](#download-the-app) | [Guide](docs/guide.md)

![A chapter in Cardsmith: ideas for one question on the left, the character taking shape on the right](docs/en/write.webp)

You start with one sentence about a character. Cardsmith asks the questions that make a character playable, your model drafts the answers, and you change whatever you like. Then it writes the card, checks it, and plays four short scenes with it so you can see how the character behaves.

It runs as a SillyTavern extension, a desktop app or a web page, in English and Chinese. It is free and open source.

## What it does

### Writes the card with you

Ten short chapters cover the idea, the setting, the character, the voice and the opening. Answer the parts you care about and let the model fill in the rest, or ask for ideas on any single question. The card beside the page fills in as you go and shows how the character will look in the chat. Every answer stays yours to edit, and every rewrite can be undone.

The result is a standard character card: description, personality, scenario, character's note, first message, example dialogue and a lorebook.

### Finds problems before you do

![The health check: problems with a fix on the left, the test conversation on the right](docs/en/playtest.webp)

Rules in code check the card as soon as it is written. After that, the health check plays four scenes with your own model: everyday talk, a conflict, questions about the world, and a player who hardly says anything. The report quotes the exact reply for each problem, links to the turn it came from, and says whether the cause is the card or a setting.

| Problem | Found by |
| --- | --- |
| The first message speaks or acts for you | Checks |
| The description describes the player instead of the character | Checks |
| Lorebook keywords that are too common, or that nobody would type | Checks and health check |
| The same phrase in almost every reply | Health check |
| The character gives in at the first push, or knows things from outside the world | Health check |
| The story stops when you say little | Health check |
| Replies cut off by a length limit | Health check, reported as a setting to change |

Most problems in the card come with a button that fixes only that part.

### Builds worlds

![A lorebook, with a test message showing which entries it brings in](docs/en/world.webp)

The same ten-chapter approach works for a setting. Cardsmith writes it as a lorebook: an overview and rules that are always sent, and places, powers, people and events that are sent only when they come up. Type a message to see which entries it would bring in, which keyword did it, and what it costs in tokens. Nothing is sent to a model for this.

### Reads books

![Making a character card from a book: the person's own lines and what the book says about them](docs/en/book.webp)

Give it a novel or a setting book as a text file, and it writes a lorebook from it, part by part. A fact is kept only if the passage it quotes is really in the book. You can then turn anyone in the book into a character card, with sample lines copied word for word and nothing from later chapters given away.

## Install

### In SillyTavern

You need SillyTavern 1.19.0 or newer. Open **Extensions**, press **Install extension**, and paste this address:

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

Refresh the page, then open Cardsmith from the magic-wand menu next to the message box. It uses the model SillyTavern is connected to.

If you installed SillyTavern with [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern), Cardsmith is already there.

### Download the app

The desktop app runs without SillyTavern, with nothing else to install. It also connects to models on your own computer, such as Ollama and LM Studio.

| System | File in the [latest release](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest) |
| --- | --- |
| macOS, Apple Silicon | `Cardsmith_…_aarch64.dmg` |
| macOS, Intel | `Cardsmith_…_x64.dmg` |
| Windows | `Cardsmith_…_x64-setup.exe` |
| Ubuntu, Debian, Mint | `Cardsmith_…_amd64.deb` |
| Other Linux | `Cardsmith_…_amd64.AppImage` |

The app is not signed by Apple or Microsoft yet, so your computer asks you to confirm the first time you open it. [How to open it on each system](docs/install.md#opening-the-app-for-the-first-time).

### In the browser

[Open the web version](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/). It works with services that accept calls from web pages, among them DeepSeek, OpenRouter, SiliconFlow, Kimi and DashScope.

You can also [run it from the source folder](docs/install.md#running-it-from-the-source-folder) or [let an AI app use it through MCP](docs/install.md#using-it-from-an-ai-app-mcp).

## Before you start

- **Models.** Any chat model that can answer in JSON. Cardsmith has been tested with DeepSeek; small local models have not been tested yet.
- **Cost.** A card takes about 6 to 8 model calls. The health check takes about 20 calls and one to three minutes.
- **Privacy.** Your text goes only to the model you connected. There is no account, no server of ours and no telemetry. The desktop app asks GitHub for a newer version when it opens.
- **Your chats.** Inside SillyTavern, the health check uses temporary chats. Your persona, lorebooks and open chat are put back when it ends, even if you close the page.
- **Limits.** Models get details wrong, small ones more often. Read the answers before you write the card. A clean report means these four scenes went well with this model, not that the card is perfect.

## Documentation

- [Guide](docs/guide.md): every step in detail, and answers to common questions
- [Installing and running](docs/install.md): first start on each system, running from source, MCP
- [Development](docs/development.md): how the code is organised, tests and releases

## Contributing

Cardsmith is developed in the [`cardsmith/` folder of Easy-SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern/tree/main/cardsmith), and [SillyTavern-Cardsmith](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith) is an automatic copy of it. Please send [issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) and pull requests to Easy-SillyTavern.

Cardsmith is not affiliated with the SillyTavern team.

## License

[MIT](LICENSE)
