<p align="right"><b>简体中文</b> | <a href="technical.en.md">English</a></p>

# 技术说明

装了什么、装在哪里，以及脚本怎么工作。给用户看的说明在[使用说明](guide.md)，改脚本之前请先看 [DESIGN.md](DESIGN.md)。

## 装在哪里

所有东西都在一个文件夹里，不改动系统。

| 系统 | 位置 |
| --- | --- |
| Mac、Linux、安卓 | `~/SillyTavern-Easy` |
| Windows | `%LOCALAPPDATA%\SillyTavern-Easy`，一般是 `C:\Users\你的用户名\AppData\Local\SillyTavern-Easy` |

Windows 上不放在「文档」或「桌面」，是为了不被 OneDrive 同步。安卓上的 Node.js 由 Termux 自己的 `pkg` 安装。

```
SillyTavern-Easy/
├── runtime/node/    自带的 Node.js
├── app/             酒馆程序，更新时整个换掉；app.prev 是上一个版本
├── data/            聊天记录、角色卡、设置，更新时不动
├── config.yaml      酒馆配置
├── backups/         备份，Windows 一般是 .zip，其他系统是 .tar.gz
├── logs/            最近 5 次的运行记录
└── easy-st.sh       工具箱本体，Windows 是 easy-st.ps1
```

## 脚本

- Mac、Linux 和 Termux 共用 [mac/easy-st.sh](../mac/easy-st.sh)。它放在 `mac/` 下是历史原因，已经装好的工具箱都从这个路径更新。Mac 上只用系统自带的 bash 3.2、curl、tar、shasum 和 ditto。
- Windows 用 [windows/easy-st.ps1](../windows/easy-st.ps1)，兼容 Windows 10 自带的 PowerShell 5.1，只用系统自带的 curl.exe、robocopy 和 .NET。文件必须保存为带 BOM 的 UTF-8。

## 下载和校验

- 酒馆来自 npm 上官方的 `sillytavern` 包（npmjs 或 npmmirror），用 `dist.integrity` 校验，再从 GitHub 取同版本的 `package-lock.json` 运行 `npm ci --ignore-scripts`。
- Node.js 用 `SHASUMS256.txt` 校验，版本按系统选择：

| 系统 | Node.js |
| --- | --- |
| macOS 13.5 以上 | 24 |
| macOS 11 到 13.4 | 22 |
| macOS 10.15 | 20 |
| Windows 10、11 | 24（x64 或 arm64），32 位系统用 22 |
| Linux，glibc 2.28 以上 | 24，32 位 ARM 用 22 |
| 安卓 | Termux 的 `nodejs-lts` |

酒馆用 `--configPath` 和 `--dataRoot` 启动，所以程序文件夹可以整个替换。酒馆默认的日志会写下完整的聊天内容，这里调到只记警告和错误。写进文件前还会再去掉一遍密钥和代理密码，诊断报告也一样。

## 命令

```
easy-st.sh install | start | menu | update | backup | restore | import | doctor | rollback | repair | uninstall
```

Windows 上：`powershell -ExecutionPolicy Bypass -File easy-st.ps1 <命令>`

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `EST_HOME` | 安装位置 |
| `EST_LANG` | `zh` 或 `en` |
| `EST_YES=1` | 不问问题，都用默认回答 |
| `EST_NO_START=1` | 装完不启动 |
| `EST_NO_BROWSER=1` | 启动时不打开浏览器 |
| `EST_NO_SHORTCUTS=1` | 不创建图标 |
| `EST_NO_CARDSMITH=1` | 不安装 Cardsmith |

## 测试

单元测试是 [tests/unit.sh](../tests/unit.sh) 和 [tests/unit.ps1](../tests/unit.ps1)，不联网，几秒钟跑完。从安装走到卸载的完整测试是 [tests/smoke.sh](../tests/smoke.sh) 和 [tests/smoke.ps1](../tests/smoke.ps1)。CI 在 macOS、Ubuntu、Termux 和 Windows 上运行它们，README 里的安装命令也会原样运行一遍。
