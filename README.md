<a name="readme-top"></a>

**简体中文** · [English](README.en.md)

<div align="center">

<img src="docs/assets/banner.svg" alt="Easy SillyTavern · 酒馆一键安装" width="100%">

### 不会命令行也能装酒馆：复制一行，几分钟装好 SillyTavern

没用过命令行也没关系：复制一行命令按回车，几分钟装好官方版酒馆，不用自己折腾 Git、Node.js 和管理员权限。

[![CI](https://img.shields.io/github/actions/workflow/status/Horace-Maxwell/Easy-SillyTavern/check.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/Horace-Maxwell/Easy-SillyTavern/actions/workflows/check.yml)
[![License](https://img.shields.io/badge/license-MIT-e0841c?style=for-the-badge)](LICENSE)
[![Mac · Windows · Linux · 安卓](https://img.shields.io/badge/Mac%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20%E5%AE%89%E5%8D%93-3a2a1e?style=for-the-badge)](#-mac-安装)
[![不要管理员密码](https://img.shields.io/badge/%E4%B8%8D%E8%A6%81%E7%AE%A1%E7%90%86%E5%91%98%E5%AF%86%E7%A0%81-2f7a46?style=for-the-badge)](#-它会自己帮你做什么)

[![Release](https://img.shields.io/github/v/release/Horace-Maxwell/Easy-SillyTavern?style=flat-square&color=f0a040)](https://github.com/Horace-Maxwell/Easy-SillyTavern/releases)
![macOS 10.15+](https://img.shields.io/badge/macOS-10.15%2B-111?style=flat-square&logo=apple&logoColor=white)
![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square&logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-glibc%202.28%2B-333?style=flat-square&logo=linux&logoColor=white)
![Android (Termux)](https://img.shields.io/badge/Android-Termux-3DDC84?style=flat-square&logo=android&logoColor=white)

**[🍎 Mac](#-mac-安装)** · **[🪟 Windows](#-windows-安装)** · [🐧 Linux](#-linux-安装) · [📱 安卓手机](#-安卓手机安装) · [🍻 装好之后](#-装好之后) · [🃏 写卡助手](#-自带写卡助手) · [🧯 遇到问题](#-遇到问题) · [🔧 给懂行的人](#-给懂行的人)

</div>

**Mac、Linux、安卓手机**：在终端里粘贴这一行，按回车（Windows 的命令不一样，见 [Windows 安装](#-windows-安装)）

```bash
bash -c "$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh || curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh)"
```

<div align="center">
<img src="docs/assets/install-mac.gif" alt="真实录屏：在 Mac 上粘贴一行命令，装完自动启动酒馆" width="760">
<br><sub>真实录屏：一台 Mac 上从粘贴命令到酒馆启动（1.4 倍速，网速不同用时会不一样）</sub>
</div>

> [!IMPORTANT]
> 这是**非官方**项目，和 SillyTavern 开发团队没有关系，装的是 SillyTavern 官方发布的版本。安装器的问题请到[本仓库的 Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues) 反馈，不要去打扰官方。

## ✨ 它会自己帮你做什么

| 特点 | 说明 |
| --- | --- |
| 🧰 **不用装别的** | 不需要 Homebrew、Xcode、Git、Node.js，也不要管理员密码 |
| 🌏 **自己看网络** | 自动测速，国内走 npmmirror / jsDelivr 镜像，国外走官方源；下载的文件都做校验 |
| 🛰️ **认得代理** | 开着「系统代理」时下载和连 AI 都自动走代理；代理软件关了但系统里残留着设置，也能认出来绕开 |
| 💻 **认得这台电脑** | Mac、Windows、Linux、安卓都能装；Apple 芯片 / Intel、x64 / ARM、系统版本，自动选对应的 Node.js；硬盘不够会提前说 |
| 🍺 **认得旧酒馆** | 发现官方版、免安装包、STL 启动器留下的聊天记录，问你要不要复制过来，原文件不动 |
| 🛟 **更新不丢记录** | 程序和聊天记录分开放；更新前自动备份，新版本有问题能一键退回 |
| 🃏 **自带写卡助手** | 顺手装好 [Cardsmith](#-自带写卡助手)：一句话写出角色卡、世界书，也能把一本小说变成世界书，把书里的人做成角色卡 |
| 🩺 **出问题有报告** | 「诊断」生成一份不含密钥和聊天内容的报告，直接发给帮你的人 |

### 和自己手动装比

| | 照官方文档手动装 | Easy SillyTavern |
| --- | :---: | :---: |
| 先装 Git、Node.js | 需要 | **不用** |
| 管理员密码 | 装依赖时一般要 | **不用** |
| 国内下载慢 | 自己找镜像 | **自动测速选源** |
| 更新 | 命令行 `git pull` / `npm install` | **工具箱选 2，先自动备份** |
| 更新后出问题 | 自己想办法 | **一键退回上一版** |
| 换电脑 | 手动拷 `data` 文件夹 | **备份 → 恢复，Mac / Windows 互通** |

| 你的设备 | 看这里 |
| --- | --- |
| 🍎 Mac（macOS 10.15 以上） | [Mac 安装](#-mac-安装) |
| 🪟 Windows 10 / 11 | [Windows 安装](#-windows-安装) |
| 🐧 Linux（Ubuntu 20.04、Debian 10 以上，Fedora、Arch 等，也包括 Steam Deck） | [Linux 安装](#-linux-安装) |
| 📱 安卓手机 | [安卓手机安装](#-安卓手机安装) |
| iPhone、iPad | 酒馆跑不了，只能在上面这些设备上用 |

> 需要 1.5 GB 空闲空间，第一次安装大约下载 200 MB，一般 1～5 分钟装完。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🍎 Mac 安装

**① 打开「终端」**

按 `⌘ Command + 空格`，输入 `终端`（系统是英文的话输入 `Terminal`），按回车。会出来一个白色或黑色的窗口。

**② 复制下面这一行，粘贴进终端，按回车**

鼠标移到下面的框上，点右上角的复制按钮 📋；然后点一下终端窗口，按 `⌘ Command + V` 粘贴，再按回车。国内外都用这一行，它会自己挑连得上的地址。

```bash
bash -c "$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh || curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh)"
```

**③ 等它装完**

- 如果弹出「“终端”想要访问“桌面”（或“文稿”“下载”）文件夹中的文件」，点 **允许**。它是在找你以前的聊天记录，以及在桌面放图标。点了「不允许」也能装好，只是桌面上不会有图标（见[遇到问题](#-遇到问题)）
- 如果它说找到了以前的聊天记录，输入前面的编号按回车就会复制过来；不需要就直接按回车
- 最后问「现在就启动酒馆吗？」时直接按回车，浏览器会自己打开酒馆

> [!NOTE]
> 整个过程**不会让你输入密码**。如果终端里出现 `Password:`，说明粘贴的不是上面那一行，关掉窗口重来就行。

<details>
<summary><b>不想用终端？</b></summary>
<br>

在本页点绿色的 **Code → Download ZIP** 下载，解压后打开 `mac` 文件夹，双击 **双击安装酒馆**。

第一次 Mac 会拦一下：点「完成」，然后去 **系统设置 → 隐私与安全性**，往下拉，点 **仍要打开**，再输入开机密码（这是 Mac 系统要的，不是安装器要的）。用终端命令就没有这一步，所以更推荐终端。

</details>

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🪟 Windows 安装

**① 打开 PowerShell**

按 `Win + R`，输入 `powershell`，按回车。会出来一个蓝色或黑色的窗口。

**② 复制下面这一行，粘贴进这个窗口，按回车**

点框右上角的复制按钮 📋，然后在窗口里按 `Ctrl + V`（或者点鼠标右键）粘贴，再按回车。国内外都用这一行，它会自己挑连得上的地址。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "cd ([IO.Path]::GetTempPath()); del easy-st.ps1 -ea 0; curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/windows/easy-st.ps1; if (!(Test-Path easy-st.ps1)) { curl.exe -fsSLo easy-st.ps1 --ssl-no-revoke -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/windows/easy-st.ps1 }; powershell -NoProfile -ExecutionPolicy Bypass -File easy-st.ps1"
```

**③ 等它装完**。问「现在就启动酒馆吗？」时直接按回车，浏览器会自己打开酒馆。

<details>
<summary><b>不想用 PowerShell？</b></summary>
<br>

在本页点绿色的 **Code → Download ZIP** 下载，**先右键「全部解压缩」**，打开解压出来的 `windows` 文件夹，双击 **双击安装酒馆**。

如果提示「Windows 已保护你的电脑」：点 **更多信息** → **仍要运行**。杀毒软件拦的话选「允许」。

</details>

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🐧 Linux 安装

打开终端，粘贴这一行，按回车。和 Mac 是同一行，不需要 `sudo`：

```bash
bash -c "$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh || curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh)"
```

装好后在应用菜单里找「酒馆 SillyTavern」和「酒馆工具箱」，或者在终端输入 `tavern`、`tavern-tools`。

如果提示找不到 `curl`，先运行 `sudo apt install curl`（Fedora 用 `sudo dnf install curl`，Arch 用 `sudo pacman -S curl`）。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 📱 安卓手机安装

> [!NOTE]
> 安卓版是新加的，已经在 Termux 的测试环境里完整跑通，但真手机千差万别。遇到问题请[发到 Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues)，帮我们把它修好。

**① 安装 Termux**

Termux 是一个免费开源的 App，酒馆靠它在手机上运行。从 [F-Droid](https://f-droid.org/packages/com.termux/) 点 `Download APK` 下载，或者从 [GitHub](https://github.com/termux/termux-app/releases) 下载名字里带 `universal` 的 apk。不要用 Google Play 上的版本，那是实验版，少功能。

**② 打开 Termux，粘贴这一行，按回车**

手机浏览器打开这个页面，点框右上角的复制按钮 📋。然后长按 Termux 的黑色屏幕，点 **Paste** 粘贴：

```bash
bash -c "$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh || curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh)"
```

手机上要多装一些东西，一般 5～15 分钟。期间**别把 Termux 从后台划掉**。问你问题时直接按回车。

**③ 以后怎么用**

打开 Termux，输入 `tavern` 按回车，手机浏览器会自己打开酒馆。工具箱是 `tavern-tools`。用完回到 Termux，按屏幕下方的 `CTRL`，再按 `C`。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🍻 装好之后

桌面上会多两个图标，Mac 和 Windows 一样（Windows 的开始菜单里也有；Linux 在应用菜单里；安卓手机用 `tavern` 和 `tavern-tools` 两个命令）：

| 图标 | 干什么用 |
| --- | --- |
| **酒馆 SillyTavern** | 双击启动，浏览器会自己打开。用的时候**别关**那个黑色窗口，用完关掉它就退出了（Mac 问你时点「终止」） |
| **酒馆工具箱** | 双击后输入编号使用，见下表 |

<table>
<tr><th>编号</th><th>做什么</th><th>编号</th><th>做什么</th></tr>
<tr><td align="center">1</td><td>启动酒馆</td><td align="center">6</td><td>从备份恢复</td></tr>
<tr><td align="center">2</td><td>检查更新（会先自动备份）</td><td align="center">7</td><td>诊断（出问题时用，在桌面生成报告）</td></tr>
<tr><td align="center">3</td><td>备份聊天记录和设置</td><td align="center">8</td><td>退回上一个版本（更新后出问题时用）</td></tr>
<tr><td align="center">4</td><td>打开数据文件夹（角色卡、聊天记录在这里）</td><td align="center">9</td><td>卸载（会先把聊天记录备份到桌面）</td></tr>
<tr><td align="center">5</td><td>从别的酒馆导入聊天记录</td><td align="center">10</td><td>安装或更新写卡助手 <a href="cardsmith/README.zh-CN.md">Cardsmith</a></td></tr>
<tr><td></td><td></td><td align="center">0</td><td>退出</td></tr>
</table>

### 第一次用

**① 打开后先弹出一个欢迎窗口**：选语言，起个名字，点 **确定**。

<img src="docs/assets/first-run-zh.png" alt="第一次打开酒馆时的欢迎窗口" width="640">

**② 连上 AI。** 酒馆只是聊天界面，回话的 AI 要另外连。一般需要一把「钥匙」（API 密钥），在 AI 服务商的网站注册、充值后创建，比如 DeepSeek 开放平台。

1. 点页面最上面一排图标里的**第 2 个（插头 🔌）**
2. 「API」选 **聊天补全**
3. 「聊天补全来源」选你的服务商，比如 **DeepSeek**
4. 把密钥粘贴进去，点 **连接**，下面的圆点变绿就好了
5. 顺手勾上「自动连接到上次的服务器」，以后打开就不用再点

> 还没有密钥也能先试试：酒馆默认连的是 AI Horde，由志愿者提供算力，不用密钥也不花钱，只是要排队，回复比较慢。

**③ 找个角色聊天。** 点页面最上面一排**最右边的角色卡图标**，选一个角色（自带一个叫 Seraphina 的），在最下面的输入框打字就行。

### 换电脑

**旧电脑**：工具箱选 **3 备份**，会弹出备份文件所在的文件夹。把这个文件拷到新电脑的**桌面**或**下载**文件夹里（微信、隔空投送、U 盘都行）。
**新电脑**：装好后在工具箱选 **6 从备份恢复**，选那个文件。Mac、Windows、Linux、安卓之间都能互相恢复。

> [!WARNING]
> 备份文件里有你的聊天记录和 API 密钥，只拷给自己，别发到群里或者发给别人。要给别人看的是下面说的「诊断报告」。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🃏 自带写卡助手

装酒馆时会一起装好写卡助手 **Cardsmith**，不用另外下载。连上 AI 以后，点输入框旁边的**魔法棒** 🪄，选「Cardsmith: Story Bible」就能打开。中文系统里界面就是中文，也可以用右上角的「中文」勾选框切换。

| 你想做什么 | 它怎么帮你 |
| --- | --- |
| **写一张角色卡** | 说一句想法，它一章一章地问，不想答的让 AI 补全，然后写卡、检查、存进酒馆，再自动试玩一遍，告诉你哪里有问题 |
| **写一个世界** | 同样一步一步来，写成一本世界书，任何角色都能用 |
| **把小说变成世界书** | 选一个 TXT 文件，它读完后整理出人物、地点、势力和规则，每条记录都拿原文核对过 |

<img src="cardsmith/docs/demo.gif" alt="写卡助手从一句话写到一张试玩过的角色卡（界面为英文，已加速）" width="760">

**更新**：工具箱选 **2 检查更新** 时会一起更新，也可以单独选 **10**。
**不想要**：在酒馆的扩展面板里点「Manage extensions」删掉它，以后更新不会再装回来。
**不开酒馆也能用**：有[网页版](https://horace-maxwell.github.io/SillyTavern-Cardsmith/)和[桌面版](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest)。完整说明见[写卡助手的介绍](cardsmith/README.zh-CN.md)。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🧯 遇到问题

| 情况 | 怎么办 |
| --- | --- |
| 浏览器没自动打开 | 在浏览器地址栏输入黑色窗口里写的地址，一般是 `http://127.0.0.1:8000` |
| 又双击了一次「酒馆 SillyTavern」 | 没关系，它发现酒馆已经开着，会直接帮你打开网页 |
| 桌面图标不见了，工具箱打不开 | 再运行一次上面的安装命令，已经装好的话它会直接打开工具箱。Windows 也可以在开始菜单里搜「酒馆」 |
| Mac 桌面上没有图标 | 打开「访达」，按 `⌘ Command + ⇧ Shift + H`，进 **SillyTavern-Easy** 文件夹，里面也有「酒馆 SillyTavern」和「酒馆工具箱」。想放到桌面的话，按住 `⌥ Option + ⌘ Command` 把它拖到桌面 |
| 连不上 OpenAI / Claude / Gemini | 打开代理软件的「系统代理」，然后**重新启动酒馆**（关掉黑色窗口再双击） |
| 装到一半网断了 | 重新粘贴那一行命令，已经装好的部分会跳过 |
| 更新后酒馆出问题 | 工具箱选 **8 退回上一个版本** |
| 酒馆突然打不开了，窗口里一堆红字 | 如果它问「现在重新下载修复吗？」，直接按回车，它会重新下载程序，聊天记录不动。没问的话，再运行一次安装命令 |
| Mac / Linux：提示「请不要在命令前面加 sudo」 | 照它说的，去掉 `sudo` 重新粘贴。安装不需要管理员权限 |
| 想用手机访问电脑上的酒馆 | 暂时不支持。安卓手机可以[直接装在手机上](#-安卓手机安装) |
| Windows：提示找不到 `curl.exe` | 系统太旧了，先装 Windows 更新，或者用上面的 ZIP 方式 |
| Windows：「Windows 已保护你的电脑」 | 点「更多信息」→「仍要运行」 |
| 手机：安装中途停下，屏幕上有红字 | 先再粘贴一次那一行命令。还不行的话，往上翻到两条虚线中间那段「诊断信息」，长按选中、复制，[发到 Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues)（比截图有用，截图常常截不全） |
| 手机：提示「你装的是 Google Play 上的 Termux」 | Play 上的是实验版，缺功能，经常装不上。卸掉它，从 [F-Droid](https://f-droid.org/packages/com.termux/) 或 [GitHub](https://github.com/termux/termux-app/releases) 重新装 Termux，再粘贴安装命令 |
| 手机：酒馆突然退出，显示 `signal 9` | 安卓 12 以上会杀后台进程。到**设置 → 开发者选项**，打开「停用子进程限制」（各家手机名字略有不同），再把 Termux 的电池优化关掉 |
| 手机：要把备份拿到 Termux 外面 | 运行一次 `termux-setup-storage` 并允许，以后备份时手机的「下载」文件夹里也会放一份 |
| 别的问题 | 工具箱选 **7 诊断**，把桌面上的「酒馆诊断报告」[发到 Issues](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues)，或者发给帮你的人。报告里没有你的密钥和聊天内容 |

安装器的问题请发到本仓库，不要去 SillyTavern 官方那边问。

---

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 📦 装了哪些东西

全部在一个文件夹里，不碰系统：

- Mac：`~/SillyTavern-Easy`（在「访达」里按 `⌘⇧H` 就能看到）
- Windows：`%LOCALAPPDATA%\SillyTavern-Easy`，一般是 `C:\Users\你的用户名\AppData\Local\SillyTavern-Easy`。故意不放「文档」「桌面」，免得被 OneDrive 同步
- Linux、安卓：`~/SillyTavern-Easy`。安卓上的 Node.js 由 Termux 自己的 `pkg` 安装

```
SillyTavern-Easy/
├── runtime/node/    私有的 Node.js
├── app/             酒馆程序（更新时整个换掉；app.prev 是上一个版本）
├── data/            聊天记录、角色卡、设置（更新时不动）
├── config.yaml      酒馆配置
├── backups/         备份（Windows 是 .zip，其他是 .tar.gz）
├── logs/            运行记录（最近 5 次）
└── easy-st.sh       工具箱本体（Windows 是 easy-st.ps1）
```

卸载：工具箱选 **9 卸载**，它会先把聊天记录备份到桌面再删（桌面放不了就放用户文件夹）。

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🔧 给懂行的人

<details>
<summary>实现细节、环境变量和命令</summary>
<br>

- Mac、Linux、Termux 共用一个脚本：[mac/easy-st.sh](mac/easy-st.sh)。放在 `mac/` 下是历史原因，已经装好的工具箱都从这个路径更新。Mac 上只用系统自带的 bash 3.2 / curl / tar / shasum / ditto
- Windows 脚本：[windows/easy-st.ps1](windows/easy-st.ps1)，兼容 Win10 自带的 Windows PowerShell 5.1，只用系统自带的 curl.exe / robocopy 和 .NET；文件必须是带 BOM 的 UTF-8
- 酒馆从 npm 上的官方 `sillytavern` 包下载（npmjs 或 npmmirror，用 `dist.integrity` 校验），再从 GitHub 拿同版本的 `package-lock.json` 跑 `npm ci --ignore-scripts`
- Node.js 用 `SHASUMS256.txt` 校验；macOS ≥ 13.5 用 Node 24，11～13.4 用 Node 22，10.15 用 Node 20；Windows 10 / 11 用 Node 24（x64 或 arm64，32 位系统用 22）；Linux 用 Node 24（32 位 ARM 用 22），要 glibc 2.28 以上；Termux 用 `pkg install nodejs-lts`
- 酒馆用 `--configPath` / `--dataRoot` 启动，程序目录可以整个替换
- 酒馆默认的 DEBUG 日志会写下完整聊天内容，这里改成 INFO，运行记录和诊断报告里都不会有
- 端到端测试：[tests/smoke.sh](tests/smoke.sh)、[tests/smoke.ps1](tests/smoke.ps1)，CI 在 macOS、Ubuntu、Termux、Windows 上都跑，README 里的安装命令也会原样跑一遍
- 常用环境变量：`EST_HOME`（安装位置）、`EST_LANG=zh|en`、`EST_YES=1`（不问问题）、`EST_NO_START=1`、`EST_NO_BROWSER=1`、`EST_NO_SHORTCUTS=1`
- 命令：`easy-st.sh install | start | menu | update | backup | restore | import | doctor | rollback | repair | uninstall`（Windows：`powershell -ExecutionPolicy Bypass -File easy-st.ps1 <命令>`）
- 两边要对齐的行为：[docs/DESIGN.md](docs/DESIGN.md)

</details>

**想帮忙？** 欢迎提 Issue 和 PR。改脚本前先看一眼 [docs/DESIGN.md](docs/DESIGN.md)，各个系统上的行为要保持一致。

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 👥 贡献者

<a href="https://github.com/Horace-Maxwell/Easy-SillyTavern/graphs/contributors"><img src="https://contrib.rocks/image?repo=Horace-Maxwell/Easy-SillyTavern" alt="contributors"></a>

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## ⭐ Star 趋势

<a href="https://star-history.com/#Horace-Maxwell/Easy-SillyTavern&Date"><img src="https://api.star-history.com/svg?repos=Horace-Maxwell/Easy-SillyTavern&type=Date" alt="Star history" width="600"></a>

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🧭 作者的其他项目

- **[FactPack](https://github.com/Horace-Maxwell/factpack)**：个人每日新闻简报助手
- **[Horosa Skill](https://github.com/Horace-Maxwell/horosa-skill)**：星阙术数 Skill
- **星阙 Horosa 工作站**：[Windows](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-Windows) · [Mac](https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-MacOS)
- **[UI-Studio](https://github.com/Horace-Maxwell/UI-Studio)**：从调研到交付的完整界面设计流程

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 🙏 致谢

- [SillyTavern](https://github.com/SillyTavern/SillyTavern) 团队和所有贡献者：酒馆本身是他们做的，这个仓库只负责帮你把它装好
- [Node.js](https://nodejs.org/)：酒馆的运行环境
- [npmmirror](https://npmmirror.com/) 和 [jsDelivr](https://www.jsdelivr.com/)：国内能顺利下载，靠的是这两个镜像
- [Termux](https://termux.dev/)：让安卓手机也能跑酒馆

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>

## 📄 许可

本仓库的脚本使用 [MIT](LICENSE) 许可。SillyTavern 本身是 AGPL-3.0，安装时从官方渠道下载，不在本仓库里。

<div align="center">
<br>
<sub>觉得好用的话，点右上角 ⭐ Star，让更多人找到它。</sub>
</div>
