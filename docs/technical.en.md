<p align="right"><a href="technical.md">简体中文</a> | <b>English</b></p>

# Technical notes

What is installed, where it goes and how the scripts work. For everyday use, see the [guide](guide.en.md). Read [DESIGN.md](DESIGN.md) (in Chinese) before changing a script.

## Where it goes

Everything lives in one folder, and nothing else on the system is changed.

| System | Location |
| --- | --- |
| Mac, Linux, Android | `~/SillyTavern-Easy` |
| Windows | `%LOCALAPPDATA%\SillyTavern-Easy` |

On Windows it stays out of Documents and the Desktop, so OneDrive does not sync it. On Android, Node.js comes from Termux's own `pkg`.

```
SillyTavern-Easy/
├── runtime/node/    its own Node.js
├── app/             SillyTavern, replaced by updates; app.prev is the previous version
├── data/            chats, characters and settings, never touched by updates
├── config.yaml      SillyTavern's configuration
├── backups/         backups, usually .zip on Windows and .tar.gz elsewhere
├── logs/            the last 5 run logs
└── easy-st.sh       the toolbox itself, easy-st.ps1 on Windows
```

## The scripts

- Mac, Linux and Termux share [mac/easy-st.sh](../mac/easy-st.sh). It sits in `mac/` for historical reasons: installed toolboxes update from that path. On a Mac it uses only what comes with the system: bash 3.2, curl, tar, shasum and ditto.
- Windows uses [windows/easy-st.ps1](../windows/easy-st.ps1). It runs on the PowerShell 5.1 that comes with Windows 10, with the bundled curl.exe, robocopy and .NET. The file has to be saved as UTF-8 with a BOM.

## Downloads and checks

- SillyTavern comes from the official `sillytavern` package on npm (npmjs or npmmirror) and is verified against `dist.integrity`. Then `npm ci --ignore-scripts` runs with the matching `package-lock.json` from GitHub.
- Node.js is verified against `SHASUMS256.txt`. The version depends on the system:

| System | Node.js |
| --- | --- |
| macOS 13.5 or newer | 24 |
| macOS 11 to 13.4 | 22 |
| macOS 10.15 | 20 |
| Windows 10 and 11 | 24 (x64 or arm64), 22 on 32-bit systems |
| Linux with glibc 2.28 or newer | 24, 22 on 32-bit ARM |
| Android | `nodejs-lts` from Termux |

SillyTavern starts with `--configPath` and `--dataRoot`, so the program folder can be replaced as a whole. Its default log records full chats, so the installer turns it down to warnings and errors. API keys and proxy passwords are also removed before anything reaches a log file or the diagnostic report.

## Commands

```
easy-st.sh install | start | menu | update | backup | restore | import | doctor | rollback | repair | uninstall
```

On Windows: `powershell -ExecutionPolicy Bypass -File easy-st.ps1 <command>`

## Environment variables

| Variable | Effect |
| --- | --- |
| `EST_HOME` | Where to install |
| `EST_LANG` | `zh` or `en` |
| `EST_YES=1` | Asks nothing and uses the default answers |
| `EST_NO_START=1` | Does not start SillyTavern after installing |
| `EST_NO_BROWSER=1` | Does not open the browser |
| `EST_NO_SHORTCUTS=1` | Creates no icons |
| `EST_NO_CARDSMITH=1` | Does not install Cardsmith |

## Tests

The unit tests, [tests/unit.sh](../tests/unit.sh) and [tests/unit.ps1](../tests/unit.ps1), take seconds and need no network. The full tests, [tests/smoke.sh](../tests/smoke.sh) and [tests/smoke.ps1](../tests/smoke.ps1), go from installing to uninstalling. CI runs them on macOS, Ubuntu, Termux and Windows, and also runs the install commands from the README word for word.
