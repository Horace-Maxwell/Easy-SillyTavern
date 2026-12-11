[English](README.md) · **简体中文**

# Cardsmith 写卡助手

这是一个酒馆（SillyTavern）扩展，帮你写出第一张角色卡。你回答几个关于故事的问题，剩下的交给你正在用的模型补全。之后 Cardsmith 会写卡、检查、存进酒馆，再替你试玩一遍。

[![CI](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml/badge.svg)](https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-e0841c)](LICENSE)
![SillyTavern 1.19.0+](https://img.shields.io/badge/SillyTavern-1.19.0%2B-3a2a1e)

## 它做什么

1. **故事设定集（Story Bible）**：一共 10 个短章节，比如灵感、约定、世界、此刻、人物、口吻、开场。想答哪题就答哪题。
   - 「Fill every blank」让模型补齐空着的题。
   - 「Inspire me」给任意一题出 3 到 10 个不同写法。
   - 模型写的答案会标「AI draft」，你改过以后标记就消失。
2. **简报**：一页写卡计划。正式写卡前先读一遍，把不对的地方改掉。
3. **写卡**：生成描述、性格、场景、角色备注、开场白、示例对话和世界书。你用什么语言写设定集，卡就用什么语言写。
4. **检查**：用代码规则抓常见错误，大多数能一键修。常见的有：开场替玩家行动、描述里写了玩家、世界书关键词没人会打出来、开场比你要求的回复长度长很多。
5. **存卡**：角色存进酒馆，世界书也绑好。
6. **试玩体检**：用你自己的模型和预设，拿存好的卡演 4 段短戏：日常、冲突、问世界设定、玩家不说话。演完检查回复，告诉你每个问题出在卡上、模型和预设上，还是设置上。卡的问题旁边有「Apply a fix」按钮可以直接修。整个过程 1 到 3 分钟。你原来的聊天、用户人设和世界书都会还原，中途关掉页面也一样。

它只用你在酒馆里连好的那个模型，不会把内容发到别的地方。

## 安装

**在酒馆里装**：打开扩展面板（积木图标），点「Install extension」，粘贴下面这个地址，再点 Install：

```
https://github.com/Horace-Maxwell/SillyTavern-Cardsmith
```

**用 [Easy SillyTavern](https://github.com/Horace-Maxwell/Easy-SillyTavern) 装**：打开酒馆工具箱，选 **10「安装或更新写卡助手 Cardsmith」**，国内网络也能直接装。菜单里没有第 10 项的话，先选 **2 检查更新**，然后关掉工具箱再打开。

装好后刷新酒馆页面，在输入框旁边的魔法棒菜单里就能找到 Cardsmith。

## 需要什么

- 酒馆 1.19.0 或更新的版本。
- 在 Chat Completion 下连好一个模型。目前用 DeepSeek 测过。能按 JSON 格式回答的模型应该都能用，更小的模型还没测。
- 用 Text Completion 接口也能写卡，但试玩体检还没在这类接口上测过。

## 要知道的

- 体检没报问题，只说明用你现在的模型和预设演这 4 段戏没出问题。模型每次表现不一样，再跑一次可能会发现新问题。
- 体检时，扩展会换上一个中性的用户人设，在临时聊天里演，并暂时关掉全局世界书。想提前结束，点屏幕上的「Stop」。
- 想写下一张卡，点顶部的「New card」：设定集会清空，已经存好的卡还留在酒馆里。
- 你填的设定集也会存进卡里（`extensions.cardsmith`），把卡分享给别人时会一起带过去。

## 开发

```bash
npm test                                   # 单元测试
ST_DIR=/path/to/SillyTavern npm run e2e    # 在真的酒馆里接假模型，把全流程点一遍
```

## 许可

MIT
