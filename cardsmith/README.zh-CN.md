<p align="right"><a href="README.md">English</a> | <b>简体中文</b></p>

# Cardsmith 写卡助手

用你正在用的模型写 SillyTavern（酒馆）角色卡和世界书，开聊之前先试玩一遍。

[打开网页版](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/) | [安装](#安装) | [下载桌面版](#下载桌面版) | [使用说明](docs/guide.zh-CN.md)

![Cardsmith 的一章：左边是一道题和几个灵感，右边是正在成形的角色](docs/zh/write.webp)

先用一句话写下你想要的角色。Cardsmith 会问清楚让角色「演得起来」的那些问题，模型先答一遍，你想改哪里就改哪里。然后它写成角色卡、做检查，再用这张卡演四段短戏，让你看到角色实际会怎么说话。

它可以装在酒馆里当扩展，也有桌面版和网页版，界面有中文和英文。免费，开源。

## 能做什么

### 和你一起写卡

十个短章节，从想法、背景、人物、说话方式一直到开场白。在意的地方自己写，其余交给模型补全；任何一题都可以单独要几个灵感。旁边的角色卡会跟着填满，也能看到角色在聊天里的样子。每个回答都能改，每次重写都能撤销。

写出来的是标准角色卡：描述、性格、场景、角色注释、开场白、对话示例和世界书。

### 先替你找出问题

![试玩体检：左边是问题和修法，右边是试玩的对话](docs/zh/playtest.webp)

卡一写好，就会先按固定规则检查一遍。接着做试玩体检：用你自己的模型演四段戏，分别是日常闲聊、起冲突、问世界设定，以及玩家几乎不说话。报告会引用出问题的那句回复，能跳到对应的那一轮，并说明原因在卡里还是在设置里。

| 问题 | 由谁发现 |
| --- | --- |
| 开场白替你说话、替你行动 | 检查 |
| 描述里写的是玩家，不是角色 | 检查 |
| 世界书关键词太常见，或者根本没人会打 | 检查和体检 |
| 几乎每条回复都出现同一句话 | 体检 |
| 一被顶撞就让步，或者知道世界之外的事 | 体检 |
| 你话一少，剧情就停住 | 体检 |
| 回复被长度限制截断 | 体检，会告诉你改哪个设置 |

卡本身的问题大多附带修正按钮，只改有问题的那一部分。

### 搭一个世界

![世界书页面：输入一句话，看它会带出哪些条目](docs/zh/world.webp)

写世界也是同样的十章。Cardsmith 会把它写成一本世界书：总览和规则每次都发送，地点、势力、人物和往事只在聊到时才发送。输入一句话，就能看到会带出哪些条目、是哪个关键词带出来的、要占多少 Token，这一步不会发给模型。

### 读一本书

![把书里的人做成角色卡：这个人说过的话，和书里写到的事](docs/zh/book.webp)

选一个 TXT 格式的小说或设定集，它会一段一段读完，写成世界书。只有引用的原文真的在书里，这条记录才会留下。书里的任何一个人都能做成角色卡：台词从原文一字不差地抄下来，后面章节的内容不会提前透露。

## 安装

### 装进酒馆

需要 SillyTavern 1.19.0 或更新的版本。打开 **扩展**，点「Install extension」，粘贴这个地址：

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

刷新页面，在输入框旁边的魔法棒菜单里打开 Cardsmith。它直接用酒馆已经连好的模型。

用 [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern) 装的酒馆已经自带 Cardsmith。以前装的没有的话，在酒馆工具箱里选 **10**，国内网络也能直接装。

### 下载桌面版

桌面版不需要酒馆，也不用另外装任何东西，还能连你自己电脑上的模型，比如 Ollama 和 LM Studio。

| 系统 | 在[最新版本](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases/latest)里下载 |
| --- | --- |
| macOS，Apple 芯片 | `Cardsmith_…_aarch64.dmg` |
| macOS，Intel 芯片 | `Cardsmith_…_x64.dmg` |
| Windows | `Cardsmith_…_x64-setup.exe` |
| Ubuntu、Debian、Mint | `Cardsmith_…_amd64.deb` |
| 其他 Linux | `Cardsmith_…_amd64.AppImage` |

桌面版还没有苹果和微软的签名，第一次打开时系统会要你确认。[各个系统怎么打开](docs/install.zh-CN.md#第一次打开桌面版)。

### 用网页版

[打开网页版](https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/)就能用。它能连允许网页直接调用的服务，比如 DeepSeek、OpenRouter、硅基流动、Kimi 和通义千问；智谱请用桌面版。

也可以[从源码文件夹运行](docs/install.zh-CN.md#从源码文件夹运行)，或者[让支持 MCP 的 AI 软件来用](docs/install.zh-CN.md#让-ai-软件来用mcp)。

## 开始之前

- **模型**：能按 JSON 格式回答的聊天模型都可以。目前用 DeepSeek 测过，小型本地模型还没有测。
- **花费**：写一张卡大约调用模型 6 到 8 次。试玩体检大约 20 次，需要一到三分钟。
- **隐私**：你写的内容只发给你连好的模型。不用注册，没有我们的服务器，也不收集数据。桌面版打开时会去 GitHub 查有没有新版本。
- **你的聊天**：在酒馆里，体检用的是临时聊天。结束后你的用户设定、世界书和原来的聊天都会恢复，中途关掉页面也一样。
- **局限**：模型会弄错细节，小模型更容易错，写卡前请把回答看一遍。报告没问题，只说明这个模型演这四段戏没出问题，不代表卡已经完美。

## 文档

- [使用说明](docs/guide.zh-CN.md)：每一步的细节和常见问题
- [安装和运行](docs/install.zh-CN.md)：各系统第一次打开、从源码运行、MCP
- [开发文档（英文）](docs/development.md)：代码结构、测试和发布

## 参与开发

Cardsmith 在 [Easy-SillyTavern 仓库的 `cardsmith/` 文件夹](https://github.com/Horace-Maxwell/Easy-SillyTavern/tree/main/cardsmith)里开发，[SillyTavern-Cardsmith](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith) 是它的自动副本。[问题](https://github.com/Horace-Maxwell/Easy-SillyTavern/issues)和 PR 请提到 Easy-SillyTavern。

Cardsmith 和 SillyTavern 开发团队没有关系。

## 许可

[MIT](LICENSE)
