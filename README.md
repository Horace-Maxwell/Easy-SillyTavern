<p align="right"><b>简体中文</b> | <a href="README.en.md">English</a></p>

# Easy SillyTavern

一行命令装好 SillyTavern（酒馆）。以后的更新、备份和修复，都在同一个工具箱里。

[Mac 和 Linux](#mac-和-linux) | [Windows](#windows) | [安卓手机](#安卓手机) | [使用说明](docs/guide.md) | [遇到问题](docs/guide.md#遇到问题)

<img src="docs/assets/hero.webp" alt="终端里的安装过程，和装好后打开的酒馆" width="100%">

不用先装 Git 和 Node.js，不需要管理员密码，也不用懂命令行：复制一行，粘贴，按回车，几分钟后浏览器里就会打开酒馆。装的是 SillyTavern 官方发布的版本，全部放在一个文件夹里，不改动系统。

这是一个非官方项目，和 SillyTavern 开发团队没有关系。安装上的问题请到[本仓库的 Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) 反馈，不要去打扰官方。

## 安装

需要 1.5 GB 空闲空间。第一次安装大约下载 200 MB，电脑上一般 1 到 5 分钟，手机上 5 到 15 分钟。

| 系统 | 要求 |
| --- | --- |
| macOS | 10.15 或更新，Apple 芯片和 Intel 都可以 |
| Windows | 10 或 11 |
| Linux | Ubuntu 20.04、Debian 10 或更新，Fedora、Arch 等，也包括 Steam Deck |
| 安卓 | 通过 Termux 运行 |

iPhone 和 iPad 上跑不了酒馆。

### Mac 和 Linux

1. 打开「终端」。Mac 上按 `Command + 空格`，输入「终端」，按回车。
2. 复制下面这一行，粘贴到终端里，按回车：

```bash
bash -c "$(s=$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh) || s=$(curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh) && printf %s "$s")"
```

3. 等它装完。问「现在就启动酒馆吗？」时按回车，浏览器会自己打开。

安装过程不会让你输入密码，前面也不要加 `sudo`。Mac 如果问能不能访问「桌面」文件夹，点「允许」：它要在桌面放图标，并找一找你以前的聊天记录。

<details>
<summary>安装过程的录像</summary>
<br>

<img src="docs/assets/install-mac.gif" alt="在 Mac 上从粘贴命令到酒馆启动" width="760">

在一台 Mac 上实际录制，1.4 倍速。用时和网速有关。

</details>

<details>
<summary>不想用终端</summary>
<br>

点本页的 **Code → Download ZIP** 下载并解压，打开 `mac` 文件夹，双击「双击安装酒馆」。

第一次打开时 Mac 会拦一下：点「完成」，去 **系统设置 → 隐私与安全性**，往下翻，点「仍要打开」，再输入开机密码。这是 Mac 系统要的，不是安装器要的。

</details>

### Windows

1. 按 `Win + R`，输入 `powershell`，按回车。
2. 复制下面这一行，在窗口里按 `Ctrl + V` 或点鼠标右键粘贴，按回车：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "cd ([IO.Path]::GetTempPath()); cmd /c '(curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/windows/easy-st.ps1 || curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/windows/easy-st.ps1) && powershell -NoProfile -ExecutionPolicy Bypass -File easy-st.ps1'"
```

3. 等它装完。问「现在就启动酒馆吗？」时按回车，浏览器会自己打开。

<details>
<summary>不想用 PowerShell</summary>
<br>

点本页的 **Code → Download ZIP** 下载，先右键选「全部解压缩」，再打开解压出来的 `windows` 文件夹，双击「双击安装酒馆」。

如果提示「Windows 已保护你的电脑」，点「更多信息」，再点「仍要运行」。

</details>

### 安卓手机

1. 安装 Termux，从 [F-Droid](https://f-droid.org/packages/com.termux/) 或 [GitHub](https://github.com/termux/termux-app/releases)（选名字里带 `universal` 的）下载。不要用 Google Play 上的版本，它缺少需要的功能。
2. 打开 Termux，长按屏幕，点 **Paste** 粘贴下面这一行，按回车：

```bash
bash -c "$(s=$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh) || s=$(curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh) && printf %s "$s")"
```

3. 等它装完，期间不要把 Termux 从后台划掉。问你问题时直接按回车。

以后打开 Termux 输入 `tavern` 就能启动，工具箱是 `tavern-tools`。安卓版在 Termux 的测试环境里完整测过，不过手机型号很多，遇到问题请[告诉我们](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues)。

## 装好以后

桌面上会多两个图标。「酒馆 SillyTavern」用来启动，用的时候不要关掉那个黑色窗口；「酒馆工具箱」用来更新、备份、恢复、导入聊天记录、诊断和卸载。Linux 上它们在应用菜单里。

酒馆只是聊天界面，回话的模型要另外连接：

1. 点最上面一排的第二个图标（插头）。
2. 「API」选「聊天补全」，再选你的服务商，比如 DeepSeek。
3. 粘贴密钥，点「连接」。圆点变绿就连好了。

密钥在服务商的网站上创建。还没有密钥，也可以先用酒馆默认的 AI Horde，它免费，只是要排队。更详细的步骤见[使用说明](docs/guide.md#第一次使用)。

## 它替你处理的事

- **下载**：自动测速，挑最快的下载源，中国大陆也能直接装。下载的文件都会校验。
- **以前的聊天记录**：发现你装过酒馆，会问要不要把记录复制过来，原来的文件不动。
- **更新**：更新前自动备份，装过的扩展会跟着走；新版本有问题，可以退回上一个版本。程序和聊天记录分开存放。
- **换电脑**：备份成一个文件，在另一台设备上恢复，Mac、Windows、Linux 和安卓之间都可以。
- **出问题时**：「诊断」会生成一份报告，里面没有密钥和聊天内容，可以直接发给帮你的人。

## 写角色卡

安装时会一起装好 [Cardsmith](cardsmith/README.zh-CN.md)。用一句话说出你想要的角色，它问问题、写卡、做检查，再试玩一遍，告诉你哪里要改。它也能写世界书，或者把一本小说变成世界书和角色卡。

<img src="cardsmith/docs/zh/write.webp" alt="Cardsmith：左边是一道题和几个灵感，右边是正在成形的角色" width="100%">

连好模型以后，在输入框旁边的魔法棒菜单里打开它。

## 文档

- [使用说明](docs/guide.md)：工具箱、第一次使用、换电脑、遇到问题怎么办
- [技术说明](docs/technical.md)：装了什么、装在哪里、命令和环境变量
- [更新记录](CHANGELOG.md)
- [参与开发](CONTRIBUTING.md)

## 许可与致谢

本仓库的脚本使用 [MIT](LICENSE) 许可。[SillyTavern](https://github.com/SillyTavern/SillyTavern) 由它的团队和贡献者开发，使用 AGPL-3.0 许可，安装时从官方渠道下载，不包含在本仓库里。国内的下载依靠 [npmmirror](https://npmmirror.com/) 和 [jsDelivr](https://www.jsdelivr.com/)，安卓版依靠 [Termux](https://termux.dev/)。

作者的其他项目：[FactPack](https://github.com/Horace-Maxwell/factpack)、[Horosa Skill](https://github.com/Horace-Maxwell/horosa-skill)、[UI-Studio](https://github.com/Horace-Maxwell/UI-Studio)，以及星阙 Horosa 工作站（[Windows](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-Windows)、[Mac](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-MacOS)）。
