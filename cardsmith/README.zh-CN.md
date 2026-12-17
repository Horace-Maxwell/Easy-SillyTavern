[English](README.md) · **简体中文**

# Cardsmith 写卡助手

**一句话写出一张角色卡，而且在你开聊之前，它已经替你试玩过了。**

这是一个酒馆（SillyTavern）扩展，也可以脱离酒馆单独使用。你回答几个关于故事的问题，剩下的交给你正在用的模型补全。之后 Cardsmith 会写卡、检查、存进酒馆，再拿这张卡演 4 段测试戏，最后告诉你哪里出了问题，点一下就能修。

[![CI](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml/badge.svg)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/tag/Horace-Maxwell/SillyTavern-Cardsmith?label=release&color=e0841c)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/tags)
![SillyTavern 1.19.0+](https://img.shields.io/badge/SillyTavern-1.19.0%2B-3a2a1e)
[![License: MIT](https://img.shields.io/badge/license-MIT-555)](LICENSE)

![完整流程：从一句话到一张试玩过的卡（已加速）](docs/demo.gif)

> **内容只留在你这里。** Cardsmith 只和你连好的那个模型通信。不用注册，没有服务器，也不收集任何数据。唯一的例外：桌面版每次打开时会去 GitHub 查一下有没有新版本。

## 30 秒装好

在酒馆里打开 **扩展**（积木图标），点「Install extension」，粘贴下面这个地址，再点 Install：

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

刷新页面，在输入框旁边的魔法棒菜单里就能找到 Cardsmith。

用 [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern) 的话更简单：新装的酒馆里已经带着它。以前装的，打开酒馆工具箱，选 **10「安装或更新写卡助手 Cardsmith」**，国内网络也能直接装。菜单里没有第 10 项，就先选 **2 检查更新**，再重新打开工具箱。

### 下载桌面版

Cardsmith 也有桌面版：不用开酒馆，不用装 Node.js，什么都不用另外装。到 [最新版本](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest) 下载：

| 你的电脑 | 下载这个文件 |
| --- | --- |
| Apple 芯片的 Mac（M1 及更新） | `Cardsmith_…_aarch64.dmg` |
| Intel 芯片的 Mac | `Cardsmith_…_x64.dmg` |
| Windows | `Cardsmith_…_x64-setup.exe`（`.msi` 是同一个软件，给用公司工具统一安装的情况） |
| Linux：Ubuntu、Debian、Mint | `Cardsmith_…_amd64.deb` |
| Linux：其他发行版 | `Cardsmith_…_amd64.AppImage` |

打开后点顶部的 **连接模型**，连上任何模型服务都行，包括智谱，以及装在你自己电脑或局域网里的 Ollama、LM Studio。角色卡和世界书会存到你选的位置。有新版本时软件会提示你更新；如果更新下载失败，可以到 [发布页](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases) 手动下载新版本。

桌面版暂时还没有苹果和微软的签名，所以第一次打开时系统会要你确认一下：

- **Mac：** 打开 .dmg，把 Cardsmith 拖进「应用程序」，再打开它。系统提示无法验证时，点「完成」。然后打开 **系统设置 → 隐私与安全性**，往下翻到关于 Cardsmith 的提示，点 **仍要打开**，再确认一次。只需要做这一次。如果系统说 Cardsmith「已损坏，无法打开」，文件其实没坏：没有苹果签名的软件下载下来，有时会被这样提示。打开「终端」，运行 `xattr -cr /Applications/Cardsmith.app`，再打开 Cardsmith 就行。
- **Windows：** 出现「Windows 已保护你的电脑」时，点 **更多信息**，再点 **仍要运行**。
- **Linux：** Ubuntu 24.04 及更新版本请用 `.deb`（`sudo apt install ./Cardsmith_…_amd64.deb`）；AppImage 需要先运行 `sudo apt install libfuse2t64`。如果窗口打开后一片空白（N 卡比较常见），在终端里命令前面加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 再启动，比如 `WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Cardsmith_…_amd64.AppImage`。

不想装软件，也可以直接用 [网页版](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/)。网页版能连 DeepSeek、OpenRouter、硅基流动、Kimi、通义千问（DashScope）这些允许网页直接调用的服务；智谱和装在自己电脑上的模型请用桌面版。网页版在你关掉标签页后就会忘掉密钥，除非你勾选「在这个浏览器里记住密钥」。

### 也可以单独用

不开酒馆也能用：Cardsmith 可以作为一个网页在你自己电脑上运行。需要 [Node.js](https://nodejs.org) 18 或更新版本（酒馆本身也要它，所以你多半已经装了）。

1. 下载这个仓库（**Code → Download ZIP**，然后解压），或者用 `git clone`。
2. Mac 双击 **Start Cardsmith.command**，Windows 双击 **Start Cardsmith.bat**，或者在文件夹里运行 `npm start`。浏览器会自动打开 Cardsmith。
3. 点顶部的 **连接模型**。选 DeepSeek、硅基流动、月之暗面（Kimi）、通义千问、智谱、Ollama、LM Studio，或者填任何通用格式（`/v1/chat/completions`）的接口地址，粘贴密钥，点 **连接并测试**。

用法完全一样，只有第 4 步不同：不是存进酒馆，而是**下载一张 PNG 角色卡**，世界书也打包在里面。在酒馆的角色列表里导入它；第一次打开这个角色时，酒馆会问要不要导入它的世界书，点「是」。这张 PNG 在其他支持角色卡的软件里也能用。密钥只保存在你的浏览器里，只发给你填的那个地址。

第一次打开时，Mac 可能提示 **Start Cardsmith.command**「来自身份不明的开发者」，不让打开。点「完成」，然后打开 **系统设置 → 隐私与安全性**，往下翻到关于它的提示，点 **仍要打开**，再确认一次。（macOS 14 及更早的版本，也可以右键点它，选「打开」。）也可以在「终端」里进入这个文件夹，运行 `npm start`。

### 也可以让 AI 软件来用（MCP）

Cardsmith 同时是一个 MCP 服务，所以支持 MCP 的 AI 软件（比如 Cherry Studio、Cursor）可以按 Cardsmith 的方法写卡和世界：AI 先问你几个故事设定集里的问题，再按 Cardsmith 自己的写作要求来写，跑一遍检查，改掉问题，最后存成酒馆能导入的文件。需要电脑上有 [Node.js](https://nodejs.org) 18 以上和这个仓库。在 AI 软件的 MCP 设置里加上：

```json
{ "mcpServers": { "cardsmith": { "command": "node", "args": ["/path/to/SillyTavern-Cardsmith/mcp/server.mjs"] } } }
```

Windows 上路径要用正斜杠写，比如 `"C:/Users/你的用户名/SillyTavern-Cardsmith/mcp/server.mjs"`：直接写一个反斜杠会让 JSON 出错。

然后直接说“用 Cardsmith 帮我做一个酒馆角色”（或者一个世界）就行。如果你的 AI 软件能列出 MCP 提示词，也可以在那里选 “make-character” 或 “make-world”。工具有：`story_bible_questions`、`writing_instructions`、`check_card`、`save_card_png`、`read_card_png`、`check_world`、`save_world_json`。文件存到“下载”文件夹（设置 `CARDSMITH_OUT` 可以换位置；AI 只能存到这个文件夹里面），不会覆盖已有的文件。故事设定集的回答会存在角色卡里，跟着卡一起走。没给图片的卡会得到一张纯色封面，每张卡的颜色不同。

## 为什么不自己手写？

| | 手写 | 用 Cardsmith |
|---|---|---|
| 从哪开始 | 一个空白的描述框 | 10 个短章节的问题，只答你在意的 |
| 没想好的部分 | 每一栏都得自己写 | 「补全所有空白」根据你已经写的答案补齐 |
| 常见错误（开场白替玩家说话、描述里写了玩家、世界书关键词没人会打） | 聊了一个小时才发现 | 存卡前就被代码规则查出来，大多数能一键修 |
| 到底好不好玩？ | 自己聊着碰运气 | 用**你自己的**模型和预设自动演 4 段戏，给出报告 |
| 口头禅反复出现、回复被截断、世界书从不触发 | 很难注意到，更难找原因 | 逐条点名，引用原文，链接到具体哪一轮，并标明是「卡」还是「设置」的问题 |
| 测试时你的聊天和世界书 | 不适用 | 测完全部还原，中途关掉页面也一样 |

## 怎么用

### 1. 故事设定集：想答哪题答哪题，剩下的让模型补

![故事设定集和 Inspire me 给出的几种写法](docs/1-story-bible.png)

一共 10 章：灵感、约定、世界、此刻、前史、人物、声音、关系、钩子、开场。右上角的「中文」决定整个界面的语言：勾上是全中文，取消是全英文（浏览器语言是中文时默认勾上）。写一句话然后点「补全所有空白」，或者在任意一题上点「给我灵感」，一次给你 3 到 10 种不同写法。模型写的答案会标「模型代写」，你改过以后标记就消失。

### 2. 大纲、写卡、检查

![写卡页面：五个步骤、写好的卡，以及检查标出的问题](docs/2-card-and-checks.png)

Cardsmith 先写一页**大纲**，你可以先改；再写**卡**：描述、性格、场景、角色注释、开场白、示例对话和世界书。你用什么语言写设定集，卡就用什么语言写。然后用代码规则**检查**。这个例子里，开场白的初稿替玩家做了动作，所以在你看到之前就已经自动重写了。

### 3. 存卡，然后试玩体检

![体检报告：按原因分组，每条都附修法](docs/3-health-check.png)

卡会存进酒馆，世界书也绑好。然后 Cardsmith 在临时聊天里用这张卡演 4 段短戏：**日常、冲突、问世界设定、玩家不说话**。评审模型逐条读回复，报告会这样分：

- **在角色卡里修改**：卡本身造成的问题，每条都有「修正」按钮。
- **角色卡之外**：模型、预设或设置造成的问题，会告诉你具体改哪个设置。改卡解决不了这类问题，Cardsmith 也不会假装能。
- 通过的检查会折叠起来，一张没问题的卡看上去就是干干净净的。

### 4. 看证据

![试玩记录：每一轮触发了哪些世界书条目](docs/4-transcript.png)

每条问题都链接到出问题的那一轮。试玩记录里能看到你说了什么、角色怎么回的、触发了哪些世界书条目，你可以自己判断。

### 5. 也可以做一个世界

![写成世界书的世界：总览和规则常驻，然后是地点、势力和人物](docs/5-world.png)

把面板最上面从 **角色卡** 切到 **世界**。世界设定集有自己的十章：灵感、约定、规则、地点、势力、人物、往事、日常、玩家、开场。**补全所有空白** 和 **给我灵感** 一样能用。最后一步写出一本**世界书**：

- 世界总览和规则**常驻**。规则插在靠近最新消息的位置，聊久了代价也不会被忘。
- 地点、势力、人物、习俗、往事和钩子只在聊天里提到时才发送。人物条目不会连带触发别的条目，秘密在开头几条消息里不会触发。
- 代码检查会标出太普通的关键词、只有一个字的中文关键词、太多常驻条目，以及内容里没写出名字的条目（标题和关键词不会发给模型）。

在酒馆里，**保存到 SillyTavern** 把它存进世界书列表，**对所有聊天开启** 把它设为全局世界书，任何角色都能用。**下载为 JSON 文件** 下载标准的世界书文件，酒馆和 RisuAI 都能导入。

### 6. 也可以从一本书做世界书

把面板最上面切到 **从书导入**，选一个纯文本文件（TXT）：小说、设定集、百科整理都行，老的 GBK 编码也能读。Cardsmith 会：

- 按章节标题（第三章、正文 第3章…）分章，用你的模型一段一段地读，每读完一段就存一次进度，中途停下、关掉窗口或者断网都几乎不丢；
- 每条记录都要引用原文，引用在书里找不到的就丢掉，书里没出现过的名字也不要；
- 把同一个人的不同叫法合到一起，但不会把只是都被叫作「少爷」「长老」的两个人、先后当过「宗主」的两个人合成一个，也不会把人和地点合到一起；
- 用全书的记录给每个人物、地点、势力、物品和事件写一个条目，再写世界总览和规则，然后在「世界」那一步打开，让你看过、改过、检查后保存。

**对着原书检查。** 在「世界」那一步点 **对照原文**，条目旁边会列出它所根据的原文；点一下条目里的某句话，最接近的几段会标出来。书的页面上还有 **谁是谁**：列出被当成同一个人的名字，以及可能是同一个人的人物，都附上书里的原话。你可以合并或拆开，之后只重写有关的条目，你在别的条目里改过的内容不动。

**看看读到了多少，重读会改什么。** 世界书做好后，书的页面上有 **覆盖报告**：每章一个小方块，表示那一章记下了多少；还列出什么也没记下的章节、没读成功的部分，以及找到了但没有条目的东西，可以一键加上条目。重新读这本书，或者合并、拆开名字之后，再打开世界书时会先列出所有改动，逐字标出差别：勾选你要的，改主意了还能撤销。你改过的条目默认不勾，你自己加的条目不会动。

**关键词试验。** 在「世界」那一步输入一句玩家可能会说的话，就能看到 SillyTavern 会把哪些条目跟着发出去、各是哪个关键词带出来的，以及大约占多少词元。不会发给模型。它还会告诉你 SillyTavern 有没有打开递归扫描：不开的话，提到一个地点不会带出那里的人。

**从这里开始读** 和 **读到** 可以选读哪几章：长篇可以只读你要玩的那一段。读到你想开始玩的地方就停，之后的内容不会进世界书，也就不会剧透。开始之前，页面会写明用哪个模型读、大约要调用多少次。密钥不对或余额不足会马上停下并说明原因；某一段被服务拒绝（内容审核）可以跳过。书只留在你的电脑上，只有正在读的那一段会发给你的模型。

## 常见问题

**支持哪些模型？** 在 Chat Completion 下连好、能按 JSON 格式回答的模型都可以。目前用 DeepSeek 测过，更小的本地模型还没测，欢迎反馈。

**要花多少？** 写一张卡大约 6 到 8 次模型调用。试玩体检大约 20 次，1 到 3 分钟。

**会不会弄乱我的聊天和设置？** 不会。体检在临时聊天里进行，会换上一个中性的用户人设，并暂时关掉全局世界书。结束后全部还原，中途关掉页面也一样。点屏幕上的「停止」会立刻还原。

**报告没问题，是不是卡就完美了？** 只说明用你现在的模型和预设演这 4 段戏没出问题。模型每次表现不一样，再跑一次可能会发现新问题。

**写完还能改吗？** 能。每一栏都是普通文本框，存好的也是普通的酒馆角色。你的设定集答案会存进卡里（`extensions.cardsmith`），分享卡时会一起带过去。

**想写第二张卡？** 点顶部的「新建角色卡」。已经存好的卡还留在酒馆里。角色卡和世界各有各的草稿，来回切换不会丢东西。

**能把卡分享出去或者用在别处吗？** 存好之后点「下载为 PNG」，会得到一张标准角色卡（V2 格式），世界书也在里面。

**单独用和在酒馆里用有什么区别？** 单独用时，试玩体检按酒馆默认的提示词结构来演，看不到你自己在酒馆里的预设。在酒馆里用，体检用的是你实际在用的预设。

## 需要什么

- 酒馆 1.19.0 或更新的版本；用桌面版什么都不需要；从源码文件夹单独运行则需要 Node.js 18 以上。
- 在 Chat Completion 下连好一个模型。用 Text Completion 接口也能写卡，但试玩体检还没在这类接口上测过。

## 开发

Cardsmith 在 [Easy-SillyTavern 仓库的 `cardsmith/` 文件夹](https://github.com/Horace-Maxwell/Easy-SillyTavern/tree/main/cardsmith)里开发。这个仓库是那个文件夹的自动副本，问题和 PR 请提到那边。

```bash
npm test                                   # 单元测试
ST_DIR=/path/to/SillyTavern npm run e2e    # 在真的酒馆里接假模型，把全流程点一遍
ST_DIR=/path/to/SillyTavern node test/shots.mjs   # 重新生成 docs/ 里的截图
npm start                                  # 单独运行
npm run e2e:standalone                     # 单独运行版的全流程测试（假模型）
npm run app                                # 开发模式运行桌面版（需要 Rust）
npm run app:build                          # 在本机打包桌面版
```

`compat.js` 是唯一碰酒馆内部接口的文件。单独运行时由 `standalone/host.js` 接管同样的调用：设置存在浏览器里，模型请求经过 `standalone/serve.mjs`（一个没有任何依赖的本地小服务器，所以任何接口都不会被浏览器跨域拦下），保存变成下载 PNG（`export.js`），试玩用一份照着酒馆结构拼的提示词（`standalone/chat.js`）。桌面版（`src-tauri/`，Tauri 2）装的是同一个页面，由 `scripts/copy-web.mjs` 按 `files.txt` 和 `standalone/` 复制；在桌面版里，模型请求由程序本身发出（不受浏览器跨域限制），文件通过保存对话框写入。网页版是同一份复制，放在 GitHub Pages 上，由浏览器直接调用模型。推送 `v*` 标签会为 macOS、Windows、Linux 打包，并生成一个草稿版本（`.github/workflows/release.yml`）；自动更新需要在仓库机密里设置 `TAURI_SIGNING_PRIVATE_KEY` 和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。酒馆更新后如果少了哪个接口，体检会停下并说明缺了什么，写卡功能照常可用。

## 许可

MIT
