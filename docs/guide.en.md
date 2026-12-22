<p align="right"><a href="guide.md">简体中文</a> | <b>English</b></p>

# Guide

- [Starting and quitting](#starting-and-quitting)
- [The first time](#the-first-time)
- [The toolbox](#the-toolbox)
- [Moving to another computer](#moving-to-another-computer)
- [Cardsmith](#cardsmith)
- [Troubleshooting](#troubleshooting)

To install, see the [README](../README.en.md#install).

## Starting and quitting

Double-click **SillyTavern** on your Desktop, and your browser opens it. Keep the console window open while you use it, and close it to quit.

You also find it in the Start menu on Windows and in the applications menu on Linux. On Linux and Android you can type `tavern` in a terminal, or `tavern-tools` for the toolbox. On Android, go back to Termux when you are done and tap `CTRL`, then `C`.

## The first time

**1. The welcome window.** Pick a language, choose a name and press **Save**.

<img src="assets/first-run-en.png" alt="The welcome window on first launch" width="640">

**2. Connect a model.** SillyTavern is the chat interface; the replies come from a provider you connect, usually with a key from the provider's website.

1. Click the second icon in the top bar, the plug.
2. Set **API** to **Chat Completion**.
3. Choose your provider under **Chat Completion Source**.
4. Paste your key and press **Connect**. The dot turns green.
5. Tick **Auto-connect to Last Server**, so you need not do this again.

You can also start without a key: SillyTavern connects to AI Horde by default, which is run by volunteers and free. Expect a queue and slower replies.

**3. Choose a character.** Click the icon at the far right of the top bar, choose a character and type in the box at the bottom. SillyTavern comes with one called Seraphina.

## The toolbox

Double-click **SillyTavern Toolbox** on your Desktop, type a number and press Enter.

| Number | What it does |
| --- | --- |
| 1 | Start SillyTavern |
| 2 | Check for updates. Backs up first |
| 3 | Back up chats and settings |
| 4 | Open the data folder, with your characters and chats |
| 5 | Import data from another SillyTavern |
| 6 | Restore from a backup |
| 7 | Diagnose. Writes a report to the Desktop, without keys or chats |
| 8 | Roll back to the previous version, if an update causes trouble |
| 9 | Uninstall. Backs up to the Desktop first |
| 10 | Install or update Cardsmith |
| 0 | Quit |

## Moving to another computer

1. On the old computer, choose **3** in the toolbox and copy the backup file to the Desktop or Downloads folder of the new one.
2. On the new computer, install SillyTavern, choose **6** in the toolbox and pick the file.

Backups work across Mac, Windows, Linux and Android.

> [!WARNING]
> A backup contains your chats and keys, so keep it to yourself. If someone is helping you, send the report from item 7 instead.

## Cardsmith

The card-writing helper is installed along with SillyTavern. Once a model is connected, click the magic wand next to the message box and choose **Cardsmith: Story Bible**. Its own [guide](../cardsmith/docs/guide.md) explains every step.

- **Updating:** item **2** updates it along with SillyTavern, and item **10** updates it alone.
- **Removing:** delete it under **Extensions > Manage extensions**. Later updates do not bring it back.
- **Without SillyTavern:** there is a [web version](https://horace-maxwell.github.io/SillyTavern-Cardsmith/) and a [desktop app](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest).

## Troubleshooting

### Starting, and the icons

| Problem | What to do |
| --- | --- |
| The browser did not open | Go to the address shown in the console window, usually `http://127.0.0.1:8000` |
| You double-clicked SillyTavern twice | No harm done. It notices that it is already running and opens the page |
| The icons are gone and the toolbox will not open | Run the install line again, and it opens the toolbox. On Windows you can also search the Start menu for SillyTavern |
| No icons on the Mac Desktop | In Finder, press `Command + Shift + H` and open **SillyTavern-Easy**. Both are in there |
| SillyTavern suddenly will not start | When it asks *Download a fresh copy now?*, press Enter. It downloads the program again and leaves your chats alone. If it does not ask, run the install line again |
| Something broke after an update | Choose **8** in the toolbox to roll back |

### Installing, and the network

| Problem | What to do |
| --- | --- |
| The connection dropped halfway | Paste the line again. Finished parts are skipped |
| *Please run this without sudo* | Paste the line again without `sudo`. No admin rights are needed |
| The terminal shows `Password:` | Something other than the install line was pasted. Close the window and try again |
| Linux: `curl` is missing | Run `sudo apt install curl` first (`sudo dnf install curl` on Fedora, `sudo pacman -S curl` on Arch) |
| Windows: `curl.exe` not found | Windows is too old. Install its updates, or use the ZIP file |
| *Windows protected your PC* | Press *More info*, then *Run anyway* |
| OpenAI, Claude or Gemini cannot be reached behind a proxy | Turn on the system proxy in your proxy app, then restart SillyTavern |

### Android

| Problem | What to do |
| --- | --- |
| The install stops with an error | Paste the line again. If it still fails, scroll up to the *Diagnostics* block between two dashed lines, copy it, and paste it into an [issue](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) |
| *This is the Google Play build of Termux* | Uninstall it, install Termux from [F-Droid](https://f-droid.org/packages/com.termux/) or [GitHub](https://github.com/termux/termux-app/releases), and paste the line again |
| SillyTavern quits with `signal 9` | Android 12 and newer end background processes. In **Settings > Developer options**, turn on *Disable child process restrictions* (the name varies), and turn off battery optimization for Termux |
| You want a backup outside Termux | Run `termux-setup-storage` once and allow it. Backups are then also copied to your Downloads folder |

### Anything else

Choose **7** in the toolbox and attach the report to an [issue](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues). It contains no keys or chats.
