# 参与贡献 · Contributing

**简体中文** · [English](#english)

谢谢你愿意帮忙。这是一个非官方安装器，和 SillyTavern 开发团队没有关系：酒馆本身的问题请去 [SillyTavern 官方仓库](https://github.com/SillyTavern/SillyTavern)，安装器的问题留在这里。

## 报告问题

1. 先在工具箱里选 **7 诊断**，生成桌面上的「酒馆诊断报告」。报告里没有你的密钥和聊天内容。
2. 到 [Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) 用问题模板提交，附上报告，写清楚系统和版本（例如 macOS 14、Windows 11、安卓 + Termux）。
3. 手机上装到一半停下的，往上翻到两条虚线中间的「诊断信息」，整段复制过来，比截图有用。

## 改脚本

- 一共两个脚本，行为要保持一致：
  - [mac/easy-st.sh](mac/easy-st.sh)：Mac、Linux、Termux 共用，必须能在 macOS 自带的 bash 3.2 下跑，只用系统自带的命令；
  - [windows/easy-st.ps1](windows/easy-st.ps1)：要兼容 Windows PowerShell 5.1，文件保存为带 BOM 的 UTF-8。
- 改之前先看 [docs/DESIGN.md](docs/DESIGN.md)，两边该对齐的行为都写在里面。改了一边，另一边也要跟上。
- 发新版本时，两个脚本里的版本号要一致，并在 [CHANGELOG.md](CHANGELOG.md) 加一节同名版本。
- README 中英文两份里的安装命令必须逐字相同；Windows 那一行不能出现 `$`（在「命令提示符」里也要能用）。
- 改完先跑几秒钟的单元测试：`bash tests/unit.sh`（Mac / Linux），`powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit.ps1`（Windows）。没有 Windows 也能用 PowerShell 7 跑后面这个，只有 Windows 才测得了的几项会跳过。
- 完整测试：`bash tests/smoke.sh`（Mac / Linux），`powershell -NoProfile -ExecutionPolicy Bypass -File tests\smoke.ps1`（Windows）。测试会在用户目录下新建「酒馆 测试」文件夹安装，不碰你已有的酒馆。提 PR 后，CI 会在 macOS、Ubuntu、Termux、Windows 上各跑一遍，也会原样跑 README 里的安装命令。

## 改写卡助手 Cardsmith

- 写卡助手的代码在 [cardsmith/](cardsmith/) 文件夹里，只在这里改。[SillyTavern-Cardsmith](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith) 仓库是它的自动副本：酒馆「按网址安装扩展」、桌面版自动更新和网页版都要用到那里。改动合进 main 后会自动同步过去，不要直接往那个仓库提交。
- 本地测试：在 `cardsmith/` 里运行 `npm test` 和 `npm run e2e:standalone`。
- 发新版本：先把 `cardsmith/manifest.json`、`cardsmith/src-tauri/tauri.conf.json` 和 `cardsmith/src-tauri/Cargo.toml` 里的版本号改成一样，再在这里打 `cardsmith-v1.4.0` 这样的标签。同步时会在 Cardsmith 仓库打上 `v1.4.0`，自动打包桌面版、更新网页版。

## 提 PR

- 一个 PR 只做一件事，写清楚改了什么、在哪些系统上试过。
- 不要提交日志、备份、诊断报告，也不要提交任何密钥或聊天内容。

所有参与者都请遵守[行为准则](CODE_OF_CONDUCT.md)。

---

<a name="english"></a>

## English

Thanks for helping. This is an unofficial installer with no connection to the SillyTavern team: report problems with SillyTavern itself to the [official repository](https://github.com/SillyTavern/SillyTavern), and installer problems here.

**Reporting a problem.** In the toolbox, choose **7 Diagnose**; it writes a report to your desktop without your keys or chats. Open an [issue](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) with the bug template, attach the report and name your system (for example macOS 14, Windows 11, Android with Termux). If a phone install stops halfway, copy the "diagnostic information" block between the two dashed lines; it is more useful than a screenshot.

**Changing the scripts.**

- [mac/easy-st.sh](mac/easy-st.sh) serves macOS, Linux and Termux. It must run under the bash 3.2 that ships with macOS and use only built-in commands.
- [windows/easy-st.ps1](windows/easy-st.ps1) must work in Windows PowerShell 5.1 and be saved as UTF-8 with BOM.
- Read [docs/DESIGN.md](docs/DESIGN.md) first: the two scripts should behave the same, so a change to one usually needs the same change in the other.
- A release bumps the version in both scripts to the same value and adds a matching section to [CHANGELOG.md](CHANGELOG.md).
- The install commands must be identical in both READMEs, and the Windows one must not contain `$` (it has to work in Command Prompt).
- Run the unit tests first, they take seconds: `bash tests/unit.sh` (macOS / Linux) or `powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit.ps1` (Windows; PowerShell 7 on a Mac or Linux runs it too, minus the few Windows-only checks).
- Then the full test: `bash tests/smoke.sh` (macOS / Linux) or `powershell -NoProfile -ExecutionPolicy Bypass -File tests\smoke.ps1` (Windows). The tests install into a separate test folder and leave your existing install alone. CI runs the smoke tests on macOS, Ubuntu, Termux and Windows, and runs the README install commands as written.

**Changing Cardsmith.** The card-writing extension lives in [cardsmith/](cardsmith/); change it only here. The [SillyTavern-Cardsmith](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith) repo is an automatic copy, kept because SillyTavern's install-from-URL, the desktop app's self-update and the web version need it at a repo root. Changes merged to main are synced there; never commit to it directly. Test with `npm test` and `npm run e2e:standalone` inside `cardsmith/`. To release, set the same version in `cardsmith/manifest.json`, `cardsmith/src-tauri/tauri.conf.json` and `cardsmith/src-tauri/Cargo.toml`, then push a tag such as `cardsmith-v1.4.0` here; the sync tags `v1.4.0` there, which builds the desktop app and updates the web version.

**Pull requests.** Keep each PR to one change, say what changed and which systems you tried it on, and never commit logs, backups, diagnostic reports, keys or chat content.

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
