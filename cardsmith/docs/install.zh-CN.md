<p align="right"><a href="install.md">English</a> | <b>简体中文</b></p>

# 安装和运行

- [装进酒馆](#装进酒馆)
- [第一次打开桌面版](#第一次打开桌面版)
- [连接模型](#连接模型)
- [从源码文件夹运行](#从源码文件夹运行)
- [让 AI 软件来用（MCP）](#让-ai-软件来用mcp)

## 装进酒馆

需要 SillyTavern 1.19.0 或更新的版本。打开 **扩展**（积木图标），点「Install extension」，粘贴 `https://github.com/Horace-Maxwell/SillyTavern-Cardsmith`，确认安装，然后刷新页面。Cardsmith 在输入框旁边的魔法棒菜单里。

用 [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern) 新装的酒馆已经自带。以前装的，打开酒馆工具箱，选 **10「安装或更新写卡助手 Cardsmith」**，国内网络也能直接装。没有第 10 项的话，先选 **2 检查更新**，再重新打开工具箱。

## 第一次打开桌面版

桌面版还没有苹果和微软的签名，所以第一次打开时要确认一次。

**macOS。** 打开 .dmg，把 Cardsmith 拖进「应用程序」，再打开它。系统提示无法验证时，点「完成」。然后打开 **系统设置 → 隐私与安全性**，往下翻到关于 Cardsmith 的提示，点「仍要打开」，再确认一次。

如果系统说 Cardsmith「已损坏，无法打开」，文件其实没坏：没有苹果签名的软件下载下来，有时会被这样提示。在「终端」里运行下面这一行，再打开 Cardsmith：

```bash
xattr -cr /Applications/Cardsmith.app
```

**Windows。** 出现「Windows 已保护你的电脑」时，点「更多信息」，再点「仍要运行」。发布页上的 `.msi` 是同一个软件，给用公司工具统一安装的情况。

**Linux。** Ubuntu 24.04 及更新的版本请用 `.deb`：

```bash
sudo apt install ./Cardsmith_*_amd64.deb
```

AppImage 需要先运行 `sudo apt install libfuse2t64`。如果窗口打开后一片空白（N 卡比较常见），这样启动：

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Cardsmith_*_amd64.AppImage
```

有新版本时软件会提示你更新。更新下载失败的话，到[发布页](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases)手动下载。

## 连接模型

在酒馆里，Cardsmith 直接用酒馆连好的模型。桌面版和网页版会在需要模型时请你连接，也可以自己点顶部的「连接模型」。

选一个服务，粘贴密钥，点「连接」。还没有密钥就点「去拿密钥」，会打开那个服务创建密钥的页面。列表里有 DeepSeek、硅基流动、月之暗面（Kimi）、通义千问、智谱、Ollama、LM Studio 等，也可以填任何通用格式（`/v1/chat/completions`）的接口地址。

密钥只发给它对应的那个服务。网页版在你关掉标签页后就会忘掉密钥，除非勾选「在这个浏览器里记住密钥」。网页版只能连允许网页直接调用的服务，所以智谱和你自己电脑上的模型请用桌面版。

## 从源码文件夹运行

需要 [Node.js](https://nodejs.org) 18 或更新的版本。

1. 下载这个仓库（**Code → Download ZIP**，然后解压），或者用 `git clone`。
2. Mac 双击 **Start Cardsmith.command**，Windows 双击 **Start Cardsmith.bat**，或者在文件夹里运行 `npm start`。浏览器会自动打开 Cardsmith。

第一次打开时，Mac 可能不让打开 **Start Cardsmith.command**。点「完成」，打开 **系统设置 → 隐私与安全性**，点「仍要打开」，再确认一次。macOS 14 及更早的版本，也可以右键点它，选「打开」。

## 让 AI 软件来用（MCP）

Cardsmith 也是一个 MCP 服务，所以 Cherry Studio、Cursor 这类 AI 软件可以用 Cardsmith 自己的问题、写作要求和检查来写角色卡和世界。电脑上要有 Node.js 18 以上和这个仓库。在 AI 软件的 MCP 设置里加上：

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

Windows 的路径用正斜杠写，比如 `C:/Users/你的用户名/SillyTavern-Cardsmith/mcp/server.mjs`。

然后直接说「用 Cardsmith 帮我做一个酒馆角色」，或者做一个世界。如果软件能列出 MCP 提示词，里面也有 `make-character` 和 `make-world`。

| 工具 | 用途 |
| --- | --- |
| `story_bible_questions` | 十章的问题 |
| `writing_instructions` | 角色卡和世界的每一部分该怎么写 |
| `check_card`、`check_world` | 和软件里一样的检查 |
| `save_card_png`、`read_card_png` | 写入和读取 PNG 角色卡 |
| `save_world_json` | 写成世界书文件 |

文件存到「下载」文件夹，不会覆盖已有的文件。设置 `CARDSMITH_OUT` 可以换一个文件夹，AI 只能存在那里面。
