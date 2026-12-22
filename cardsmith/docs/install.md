<p align="right"><b>English</b> | <a href="install.zh-CN.md">简体中文</a></p>

# Installing and running

- [In SillyTavern](#in-sillytavern)
- [Opening the app for the first time](#opening-the-app-for-the-first-time)
- [Connecting a model](#connecting-a-model)
- [Running it from the source folder](#running-it-from-the-source-folder)
- [Using it from an AI app (MCP)](#using-it-from-an-ai-app-mcp)

## In SillyTavern

You need SillyTavern 1.19.0 or newer. Open **Extensions** (the blocks icon), press **Install extension**, paste `https://github.com/Horace-Maxwell/SillyTavern-Cardsmith` and confirm. Refresh the page. Cardsmith is in the magic-wand menu next to the message box.

With [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern), new installs already include it. On an older one, open the toolbox and choose **10, Install or update Cardsmith**. If there is no item 10, choose **2, Check for updates** first and open the toolbox again.

## Opening the app for the first time

The app is not signed by Apple or Microsoft yet, so your computer asks you to confirm once.

**macOS.** Open the .dmg and drag Cardsmith to Applications, then open it. When macOS says it cannot check the app, press **Done**. Open **System Settings > Privacy & Security**, scroll to the message about Cardsmith, press **Open Anyway** and confirm.

If macOS says Cardsmith *is damaged and can't be opened*, the file is fine; macOS shows this for some downloaded apps that Apple has not signed. Run this in Terminal and open Cardsmith again:

```bash
xattr -cr /Applications/Cardsmith.app
```

**Windows.** When *Windows protected your PC* appears, press **More info**, then **Run anyway**. The `.msi` on the release page is the same app, for installing through company tools.

**Linux.** On Ubuntu 24.04 and newer, use the `.deb`:

```bash
sudo apt install ./Cardsmith_*_amd64.deb
```

The AppImage needs `sudo apt install libfuse2t64` first. If the window opens blank, which is common with NVIDIA graphics, start it like this:

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Cardsmith_*_amd64.AppImage
```

The app tells you when a new version is out. If the update cannot be downloaded, get it from the [releases page](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases).

## Connecting a model

Inside SillyTavern, Cardsmith uses the model SillyTavern is connected to. The app and the web version ask for one when something needs it, or when you press **Connect a model** at the top.

Choose a service, paste its key and press **Connect**. **Get a key** opens the page where the service makes one. The list includes DeepSeek, SiliconFlow, Kimi, DashScope, Zhipu, OpenRouter, OpenAI, Ollama and LM Studio, and any other address that speaks the OpenAI format works too.

A key is sent only to the service it was typed for. The web version forgets it when you close the tab, unless you tick **Remember the key in this browser**. The web version can only reach services that accept calls from web pages, so for Zhipu or a model on your own computer, use the app.

## Running it from the source folder

This needs [Node.js](https://nodejs.org) 18 or newer.

1. Download the repository (**Code > Download ZIP**, then unzip it) or clone it.
2. Double-click **Start Cardsmith.command** on macOS or **Start Cardsmith.bat** on Windows, or run `npm start` in the folder. Your browser opens Cardsmith.

The first time, macOS may refuse to open **Start Cardsmith.command**. Press **Done**, open **System Settings > Privacy & Security**, press **Open Anyway** and confirm. On macOS 14 and older you can also right-click the file and choose **Open**.

## Using it from an AI app (MCP)

Cardsmith is also an MCP server, so an AI app such as Claude Desktop, Claude Code, Cursor or Cherry Studio can write cards and worlds with Cardsmith's own questions, instructions and checks. It needs Node.js 18 or newer and this repository on your computer. Add this to the app's MCP settings:

```json
{
  "mcpServers": {
    "cardsmith": {
      "command": "node",
      "args": ["/path/to/SillyTavern-Cardsmith/mcp/server.mjs"]
    }
  }
}
```

On Windows, write the path with forward slashes, for example `C:/Users/you/SillyTavern-Cardsmith/mcp/server.mjs`.

Then ask for a SillyTavern character or a world made with Cardsmith. If your app lists MCP prompts, `make-character` and `make-world` are there too.

| Tool | What it does |
| --- | --- |
| `story_bible_questions` | The questions of the ten chapters |
| `writing_instructions` | How each part of a card or a world is written |
| `check_card`, `check_world` | The same checks as in the app |
| `save_card_png`, `read_card_png` | Write and read PNG character cards |
| `save_world_json` | Write a World Info file |

Files go to your Downloads folder and never replace an existing one. Set `CARDSMITH_OUT` to use another folder; the AI can save only inside it.
