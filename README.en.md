<p align="right"><a href="README.md">简体中文</a> | <b>English</b></p>

# Easy SillyTavern

Install SillyTavern with one line. Updates, backups and repairs are then in one toolbox.

[Mac and Linux](#mac-and-linux) | [Windows](#windows) | [Android](#android) | [Guide](docs/guide.en.md) | [Troubleshooting](docs/guide.en.md#troubleshooting)

<img src="docs/assets/hero-en.webp" alt="The installation in a terminal, and SillyTavern open in the browser afterwards" width="100%">

You need no Git, no Node.js, no admin password and no experience with a terminal. Copy one line, paste it, press Enter, and SillyTavern opens in your browser a few minutes later. It installs the official SillyTavern release into a single folder and leaves the rest of your system alone.

This is an unofficial project and is not affiliated with the SillyTavern team. Please report installer problems [here](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues), not to them.

## Install

You need 1.5 GB of free space. The first install downloads about 200 MB and usually takes 1 to 5 minutes on a computer, or 5 to 15 on a phone.

| System | Requirement |
| --- | --- |
| macOS | 10.15 or newer, Apple silicon or Intel |
| Windows | 10 or 11 |
| Linux | Ubuntu 20.04, Debian 10 or newer, Fedora, Arch and others, including Steam Deck |
| Android | Runs inside Termux |

SillyTavern cannot run on an iPhone or iPad.

### Mac and Linux

1. Open a terminal. On a Mac, press `Command + Space`, type *Terminal* and press Enter.
2. Paste this line and press Enter:

```bash
bash -c "$(s=$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh) || s=$(curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh) && printf %s "$s")"
```

3. Wait for it to finish. When it asks *Start SillyTavern now?*, press Enter, and your browser opens it.

The installer never asks for a password and does not need `sudo`. If macOS asks whether Terminal may access your Desktop folder, choose *Allow*: it places the icons there and looks for chats from an earlier install.

<details>
<summary>A recording of the installation</summary>
<br>

<img src="docs/assets/install-mac-en.gif" alt="From pasting the line to SillyTavern running on a Mac" width="760">

Recorded on a Mac, at 1.4 times the speed. The time depends on your connection.

</details>

<details>
<summary>Without a terminal</summary>
<br>

Choose **Code > Download ZIP** on this page, unzip it, open the `mac` folder and double-click **双击安装酒馆** ("double-click to install").

macOS blocks it the first time. Press *Done*, open **System Settings > Privacy & Security**, scroll down, press *Open Anyway* and enter your login password. macOS asks for it, not the installer.

</details>

### Windows

1. Press `Win + R`, type `powershell` and press Enter.
2. Paste this line with `Ctrl + V` or a right-click, and press Enter:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "cd ([IO.Path]::GetTempPath()); cmd /c '(curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/windows/easy-st.ps1 || curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/windows/easy-st.ps1) && powershell -NoProfile -ExecutionPolicy Bypass -File easy-st.ps1'"
```

3. Wait for it to finish. When it asks *Start SillyTavern now?*, press Enter, and your browser opens it.

<details>
<summary>Without PowerShell</summary>
<br>

Choose **Code > Download ZIP** on this page, right-click the file and choose *Extract All*, then open the `windows` folder and double-click **双击安装酒馆**.

If you see *Windows protected your PC*, press *More info*, then *Run anyway*.

</details>

### Android

1. Install Termux from [F-Droid](https://f-droid.org/packages/com.termux/) or [GitHub](https://github.com/termux/termux-app/releases) (the file with `universal` in its name). The version on Google Play lacks features this needs.
2. Open Termux, long-press the screen, tap **Paste** to paste this line, and press Enter:

```bash
bash -c "$(s=$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh) || s=$(curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh) && printf %s "$s")"
```

3. Wait for it to finish, and keep Termux open meanwhile. Press Enter whenever it asks something.

From then on, type `tavern` in Termux to start SillyTavern, or `tavern-tools` for the toolbox. The Android version passes the full test run in a Termux test environment, but phones differ, so please [tell us](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) if something goes wrong.

## After installing

Two icons appear on your Desktop. **SillyTavern** starts it; keep its console window open while you use it. **SillyTavern Toolbox** updates, backs up, restores, imports old chats, diagnoses and uninstalls. On Linux they are in the applications menu.

SillyTavern is the chat interface. The model that replies has to be connected:

1. Click the second icon in the top bar, the plug.
2. Set **API** to **Chat Completion** and choose your provider.
3. Paste your key and press **Connect**. The dot turns green.

You create the key on the provider's website. Without one, you can start with AI Horde, SillyTavern's default: it is free, but there is a queue. The [guide](docs/guide.en.md#the-first-time) has more detail.

## What it takes care of

- **Downloads.** It picks the fastest source by itself, also from mainland China, and verifies every file.
- **Earlier chats.** If it finds another SillyTavern on your computer, it offers to copy the chats over and leaves the originals alone.
- **Updates.** Each one starts with a backup, your extensions move along with it, and a bad version can be rolled back. The program and your data are kept apart.
- **A new computer.** A backup is one file, and it restores on Mac, Windows, Linux and Android alike.
- **Problems.** *Diagnose* writes a report without keys or chats, ready to send to whoever is helping you.

## Writing character cards

The installer also sets up [Cardsmith](cardsmith/README.md). Describe the character you want in one sentence; it asks the questions, writes the card, checks it, and plays test scenes to show you what to change. It also writes lorebooks, and can turn a novel into a lorebook and character cards.

<img src="cardsmith/docs/en/write.webp" alt="Cardsmith: ideas for one question on the left, the character taking shape on the right" width="100%">

Once a model is connected, open it from the magic-wand menu next to the message box.

## Documentation

- [Guide](docs/guide.en.md): the toolbox, the first time, moving to another computer, troubleshooting
- [Technical notes](docs/technical.en.md): what is installed and where, commands and environment variables
- [Changelog](CHANGELOG.md) (in Chinese)
- [Contributing](CONTRIBUTING.md)

## License and credits

The scripts in this repository are under the [MIT](LICENSE) license. [SillyTavern](https://github.com/SillyTavern/SillyTavern) is made by its own team and contributors under AGPL-3.0; it is downloaded from official sources during the installation and is not included here. Downloads in mainland China rely on [npmmirror](https://npmmirror.com/) and [jsDelivr](https://www.jsdelivr.com/), and the Android version on [Termux](https://termux.dev/).

More from the author: [FactPack](https://github.com/Horace-Maxwell/factpack), [Horosa Skill](https://github.com/Horace-Maxwell/horosa-skill), [UI-Studio](https://github.com/Horace-Maxwell/UI-Studio), and the Horosa workstation for [Windows](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-Windows) and [Mac](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-MacOS).
