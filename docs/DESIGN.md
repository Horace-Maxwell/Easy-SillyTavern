# Easy SillyTavern 设计说明

两份脚本，**行为要一样**：用户换一台设备，看到的步骤、文件夹、菜单、提示都一致。这份文档是共同的约定，改了行为就同步改这里。

- `mac/easy-st.sh`：macOS、Linux、安卓（Termux）共用。放在 `mac/` 下是历史原因：所有装好的工具箱都从这个路径自更新，所有发出去的安装命令也指着它，不能搬。系统之间的差别用 `PLATFORM`（`mac` / `linux` / `termux`）分开
- `windows/easy-st.ps1`：Windows

## 目标用户

从没装过软件、不会命令行、可能在国内网络下、可能开着代理、可能只有一台手机的人。所以：

1. 不要求任何前置软件，不要管理员权限
2. 能自己判断的绝不问；必须问的只问「是/否」或「输入编号」
3. 任何失败都给一句人话 + 下一步该做什么。安装完成后默认是「运行诊断，把报告发给帮你的人」；**第一次安装失败时工具箱还不存在**，要说「再运行一次，还不行就截图发到 Issues」；系统不支持的情况再试也没用，不要叫用户重试
4. 重复运行安全：装到一半断了，再跑一次就从断的地方继续。`state.env` 里的 `SETUP=done` 是安装走完最后一步才写的，没有它（也没有 v0.1.0 写的 `SHORTCUTS`）就继续安装，有了才进工具箱
5. 说出去的话要算数：说备份在哪，备份就得真的在那；说报告里没有聊天内容，就得真的没有。这几条都有测试

## 安装目录

| 系统 | 默认位置 | 覆盖 |
| --- | --- | --- |
| macOS、Linux、Termux | `~/SillyTavern-Easy` | `EST_HOME` |
| Windows | `%LOCALAPPDATA%\SillyTavern-Easy`（不放「文档」「桌面」，避开 OneDrive 同步） | `EST_HOME` |

```
SillyTavern-Easy/
├── .easy-sillytavern   标记文件；卸载前必须看到它才删目录
├── easy-st.sh / .ps1   工具箱本体（安装时复制进来）
├── state.env           key=value：REGION、PORT、PROXY=off、SHORTCUTS（用 | 隔开的路径）、ADDONS（扩展已经带齐的酒馆版本）、SETUP=done
├── run.info            运行中的酒馆的「进程号 端口」，退出时删掉（仅 Mac 脚本）
├── .lock、.running     正在安装 / 正在运行的标记，见下
├── runtime/node/       私有 Node.js（Termux 没有这个，见下）
├── runtime/nogit/      占位 git（仅 Mac 需要）
├── runtime/npmrc       私有 npm 配置（registry、关掉 fund/audit）
├── app/                SillyTavern 程序，更新时整个替换
├── app.prev/           上一个版本，用于退回
├── data/               --dataRoot，用户数据，更新不动
├── config.yaml         --configPath
├── backups/            auto-*（更新前的，只留 5 份）、before-*（恢复、导入前的，两周内的都留着，更早的留 3 份）、manual-*；Mac 是 .tar.gz，Windows 是 .zip
└── logs/st-*.log       最近 5 次运行记录
```

## 安装命令

**只有一条命令，不分国内国外**，「能自己判断的绝不问」。先试 `fastly.jsdelivr.net`，失败换 `raw.githubusercontent.com`。第一个地址带 `-m 30`：国内网络可能连上了但不给数据，没有这个上限就会一直卡着。

- **没下完的脚本不能跑**：`-m` 到时间时，前半个文件已经写出来了。所以 Mac 那条先存进变量，`curl` 成功了才打印；Windows 那条用 `cmd /c` 的 `||` 和 `&&` 看 `curl` 的退出码
- Mac、Linux、Termux：`bash -c "$(s=$(curl …) || s=$(curl …) && printf %s "$s")"`。整个脚本是当作一个参数传给 bash 的，Linux 上一个参数最多 128 KB，所以 `easy-st.sh` 不能超过这个大小（CI 卡在 120000 字节）
- Windows：`powershell -NoProfile -ExecutionPolicy Bypass -Command "…"`。**外层必须是 `powershell -Command`，里面不能出现 `$`**：这样同一行在 PowerShell 和「命令提示符」里都能跑（用户分不清这两个，粘错地方是最常见的失败）。在 PowerShell 里，双引号字符串中的 `$` 会被外层展开，所以用 `[IO.Path]::GetTempPath()` 而不是 `$env:TEMP`
- `curl.exe` 要带 `--ssl-no-revoke`：系统自带的 curl 用 Windows 的证书检查，有些网络查不到证书吊销列表，所有 https 都会失败。别用 `--ssl-revoke-best-effort`，老版本 Win10 自带的 curl 不认识它（脚本里是先测支不支持才用）

两份 README 里的命令必须一字不差，CI 会检查，还会把它们原样跑一遍。

## 安装流程（install）

1. **检查电脑**：系统版本、CPU 架构、剩余空间（< 1.5 GB 就停）、是否已安装（已安装则当作「更新 + 修复」）。安装位置以后会被整个删掉，所以 `EST_HOME` 是盘符、用户文件夹、它们的上一层，或者一个已经有别的东西的文件夹时，直接拒绝。先拿锁、清掉上次装到一半的文件，再看空间
2. **选源**：
   - 先找代理（见下），能用就设到 `http(s)_proxy`
   - 并行探测 `registry.npmjs.org/sillytavern/latest` 和 `registry.npmmirror.com/sillytavern/latest`，谁快用谁；npmmirror 快 ⇒ `REGION=cn`
   - Node.js：cn 先 `cdn.npmmirror.com/binaries/node`，否则先 `nodejs.org/dist`，失败换另一个
   - 走代理时两个都连不上，就去掉代理再测一次（代理软件开着、但线路断了很常见），还不行才报错
   - GitHub 小文件（锁文件、分词器、工具箱自更新）：cn 顺序 `fastly.jsdelivr.net` → `cdn.jsdelivr.net` → `raw.githubusercontent.com`，否则反过来
   - **不用第三方 GitHub 加速代理**（ghproxy 之类），没法校验内容
3. **Node.js**：从 `index.json` 取对应大版本的最新版，下载后用 `SHASUMS256.txt` 校验，校验不通过换另一个源。同一个大版本里有新的也要更新（安全修复都在小版本里）；新的先在旁边解开、跑一下 `node -v`，能用才换。更新不成但旧的还能用，就接着用旧的
   - macOS：≥ 13.5 → 24；11～13.4 → 22；10.15 → 20（提示已停止维护）；更旧 → 拒绝
   - Windows：10 / 11 → 24（x64 或 arm64 的 zip；CPU 看注册表里的 `PROCESSOR_ARCHITECTURE`，ARM 电脑上模拟运行的 PowerShell 会谎报 AMD64）；32 位系统 → 22（Node 23 起没有 32 位版）；更旧 → 拒绝
   - Linux：x64、arm64 → 24；32 位 ARM → 22（Node 24 起没有）；glibc 低于 2.28、musl（Alpine）→ 拒绝并说明
   - Termux：`pkg upgrade` 后 `pkg install nodejs-lts`。官方编译的 Node.js 在安卓上跑不了（C 库不同）。这时 `NODE_DIR` 指向 `$PREFIX`，**绝不能走删除旧 Node 的那段代码**
4. **SillyTavern**：取 `sillytavern/latest` 的 `version`、`dist.tarball`、`dist.integrity`，下载后用 integrity 校验（不通过换另一个源），解到 `app.new/`
   - 先比较 `engines.node`：最新版要求的 Node 比这台设备能用的新时，翻全部版本，挑最新的、跑得动的正式版。旧系统就留在这个版本，不会被装坏
   - npm 包里没有 `package-lock.json`：从 GitHub 拿 `SillyTavern/SillyTavern@<版本>/package-lock.json`，检查里面的 `version` 一致才用，然后 `npm ci`；拿不到就 `npm install --no-save`
   - npm 参数固定：`--omit=dev --ignore-scripts --no-audit --no-fund`，`NODE_ENV=production`，缓存放 `runtime/npm-cache`（装完删掉），失败换另一个 registry 再试一次
   - 更新前剩余空间不到 1 GB 就停，什么都不动
   - 用户点「Install for all users」装的扩展在 `app/public/scripts/extensions/third-party`，服务器插件在 `app/plugins`，都在会被换掉的 `app/` 里。换之前把旧程序里有、新程序里没有的复制过去；复制不成就不换。退回上一个版本时也一样。0.4.0 以前的工具箱不会带。`state.env` 里的 `ADDONS` 记着哪个版本的扩展已经带齐了，和现在的版本对不上就从 `app.prev` 捡回来。不能只记一个 `done`：新工具箱记过以后，旧工具箱还可能再更新一次（粘贴安装命令只开了菜单、旧工具箱正更新到一半）
   - 成功后 `app → app.prev`，`app.new → app`；换不上就把旧的放回去。重装同一个版本（修复）时，换下来的那份坏的直接删掉，`app.prev` 留着不动。换到一半断电的，下次启动或安装时把旧程序放回原位
5. **配置**：没有 `config.yaml` 就复制 `app/default/config.yaml`，把 `git.backend` 改成 `builtin`。`logging.minLogLevel` 从 0 或 1 改成 2（WARN）：DEBUG 会把发给 AI 的完整聊天内容写进运行记录；INFO 也会写下 AI Horde、NovelAI 的回复、语音转的文字、图片描述。启动时的版本和网址不受级别影响。这一步在启动时也要做（旧工具箱自更新后，那一次更新走的还是旧代码），改的时候顺手删掉旧记录
6. **分词器**：`deepseek qwen2 nemo command-r command-a` 预先下到 `data/_cache/<名字>.json.gz`，失败不报错
7. **导入旧数据**：`data/default-user` 还不存在时，找电脑上别的酒馆数据（见下），列出来让用户选编号，回车跳过
8. **快捷方式**：「酒馆 SillyTavern」（start）和「酒馆工具箱」（menu）
   - Mac：桌面，安装目录里也总放一份；往桌面写失败（用户在系统弹窗里点了「不允许」）时提示去安装目录找，并打开那个文件夹
   - Windows：桌面、开始菜单、安装目录各一份
   - Linux：`~/.local/share/applications` 和桌面放 `.desktop`（桌面位置用 `xdg-user-dir`，中文系统上是 `~/桌面`），`~/.local/bin` 放 `tavern`、`tavern-tools` 两个命令
   - Termux：`$PREFIX/bin` 放 `tavern`、`tavern-tools`
9. 问「现在就启动吗？」，默认是

同一时间只让一个窗口动程序文件和数据（安装、更新、修复、恢复、导入、退回、卸载），这时也不让启动酒馆：

- Mac 脚本用文件夹 `.lock/pid` 记进程号，那个进程不在了就直接接手
- Windows 用一直开着、不让别人打开的文件 `.lock`。窗口被强行关掉、断电时系统会自己放开，不会留下解不开的锁。0.4.0 以前的锁是写着进程号的文件，那个 `powershell` 还在的话也算有人占着

下载只走 https（`--proto '=https'`，跳转也算）。下载大文件时 curl 带 `--speed-time 30 --speed-limit 1000`：国内网络常见「连上了但不给数据」，不设会一直卡住。

Mac、Linux 上发现命令前面加了 `sudo`（`SUDO_USER` 有值）就拒绝：装出来的文件归管理员，以后普通身份打不开。安装目录写不进去时，给出 `sudo chown` 那一行修法。

## 启动（start）

1. 如果「这一份」酒馆已经在跑 → 打开浏览器，退出。**别的酒馆占着端口不算**，要换个端口启动。判断方法：
   - Mac、Linux、Termux：启动时把进程号和端口写进 `run.info`（`sh -c 'echo "$$ …" > run.info; exec node …'`），查的时候看这个进程号的命令行里还有没有 `server.js`。不扫端口：手机和不少 Linux 上没有 `lsof`，安卓也不让看。也不比路径：`lsof` 和 `ps` 显示中文路径时会转义
   - Windows：见最后一节
   - 图标连点两次时，第一份可能还没开始监听端口，也不能再开第二份：两份会抢着写同一份聊天记录
2. 选端口：`state.env` 里的 PORT 空闲就用，否则 8000 起第一个空闲端口
3. 每次启动都重新检测代理；有可用代理就加 `--requestProxyEnabled=true --requestProxyUrl=<代理>`（`state.env` 里 `PROXY=off` 可关掉）
4. `cd app && node server.js --configPath <config.yaml> --dataRoot <data> --port <端口>`，输出同时写到 `logs/`。写之前每一行都过一遍 `redact`：酒馆会把完整的代理地址、带密钥的网址原样写出来
5. 窗口顶部用中文告诉用户：别关窗口、用完关窗口、浏览器没开就访问哪个地址、是否在走代理
6. 异常退出时提示错误码和诊断；Ctrl+C / 关窗口不算异常。酒馆启动失败时退出码是 0，只在输出里说 `A critical error has occurred`，所以这句话也算异常退出
7. 异常退出而且运行记录里有 `Cannot find module`、`MODULE_NOT_FOUND`、`SyntaxError` 时，多半是程序文件缺了（杀毒软件删的、硬盘满时更新到一半）：问一句「现在重新下载修复吗」，默认是，然后强制重装 `app/`，`data/` 不动。命令行里是 `repair`。安装 / 更新时「已经是最新版」也要先粗查一下文件全不全（`node_modules/express` 在不在）才跳过

## 代理检测

| 系统 | 从哪读 |
| --- | --- |
| macOS | `scutil --proxy`：HTTPS → HTTP → SOCKS 依次看 `*Enable` |
| Windows | `HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings` 的 `ProxyEnable` / `ProxyServer`（可能是 `host:port`，也可能是 `http=…;https=…`） |

- 环境变量里已有 `https_proxy` 等就直接用（Linux、Termux 只看环境变量）。没写 `http://` 的补上，curl 认、酒馆不认
- 工具箱开着时用户可能开关代理软件，所以每次重新检测前，先清掉上一次自己设的环境变量
- 代理地址里可能带账号密码，显示和写报告时用 `safe_url` 去掉
- 读到系统代理后先测端口通不通（Mac 用 `nc -z -G 2`，Windows 用 `Test-NetConnection` 或 `TcpClient`）。**不通就当没有**（代理软件关了但设置残留，是最常见的「全都连不上」原因）
- SOCKS 代理用 `socks5://`，其余用 `http://`

## 找旧数据

找 `…/SillyTavern/data/default-user` 这种结构，排除本安装自己：

- macOS、Linux、Termux：`~/SillyTavern*/data`、`~/SillyTavern*/SillyTavern/data`，以及桌面、下载、文稿里 6 层以内
- Windows：`%USERPROFILE%\SillyTavern*`、每个本地硬盘根目录的 `X:\SillyTavern*`（往下 2 层），以及桌面、下载、文档里 6 层以内。Windows 上解压出来的文件夹名五花八门（`SillyTavern-release`、`SillyTavern-1.13.0`、`SillyTavern-Launcher\SillyTavern`），所以只认 `…\data\default-user` 结构，不要求上一层叫 `SillyTavern`；跳过 `node_modules`、`.git`、`AppData` 和链接文件夹

每一项显示「N 个角色、M 段聊天」帮用户认。导入是**复制合并**（Mac 用 `ditto`，Linux、Termux 用 `cp -R`，Windows 用 `robocopy /E`），导入前如果已有数据先自动备份，备份不成（或者有文件没备份上）就不导入。酒馆开着时不让导入：网页一保存设置就会盖掉刚导入的。

恢复备份：列出 `backups/` 和桌面、下载、用户文件夹里的 `酒馆数据备份-*` / `SillyTavern-backup-*`。两边都同时认 `.zip` 和 `.tar.gz`，换设备时直接拷过来就能恢复（Linux、Termux 解 zip 要有 `unzip` 或 `python3`）。

- 先完整解开再动现在的数据：没传完、坏了的备份直接拒绝
- 恢复是合并：同名的换成备份里的，备份以后新加的角色和聊天留着
- 只恢复 `data/`。备份里的 `config.yaml` 是给人手动查的，不会自动换上：换电脑时旧的端口、代理设置常常不能用
- `before-*` 不能只按份数删：挨个试几份备份时，第一份「恢复前」里才是今天的聊天
- 备份先写成 `.part`，做完再改名，半个备份不会被当成好的
- 0.4.0 以前 Mac 上做的备份里夹着 `._名字` 文件，恢复时删掉，不然酒馆里会多出打不开的角色

备份里有 `secrets.json`，所以备份时要提醒用户别发给别人。

## 工具箱菜单（menu）

编号和顺序两边一样：

```
1) 启动酒馆
2) 检查更新         运行中拒绝；先自更新工具箱 → Node → 有新版酒馆才自动备份、再换 → 配置 → 分词器 → 快捷方式
3) 备份             data + config.yaml，排除 data/_cache、_webpack、_uploads。Linux / Termux 的 tar 返回 1 只是「打包时文件在变」，不算失败
4) 打开数据文件夹
5) 从别的酒馆导入
6) 从备份恢复       列 backups/ 里的全部备份，加上桌面和下载文件夹里以 酒馆数据备份- SillyTavern-backup- manual- auto- before- final- 开头的 .zip / .tar.gz（两边的格式都认）；选编号；恢复前先备份当前
7) 诊断
8) 退回上一个版本   app ⇄ app.prev
9) 卸载             先问要不要备份到桌面（默认要），再确认删除（默认不删）。备份绝不能留在安装目录里：桌面放不了就放用户文件夹，都不行就不卸载；有文件没备份上也不卸载。`backups/` 里以前的备份会一起删，删之前要说
0) 退出
```

## 诊断报告

存到桌面 `酒馆诊断报告-<时间>.txt` 并打开。桌面写不进去（Mac 点过「不允许」、Windows 的受控制文件夹访问）就依次换安装目录、用户文件夹；**要真的写一次才算数**，Mac 上被拒绝的桌面看起来是存在的。内容：工具箱版本、系统、架构、剩余空间、Node / 酒馆版本、state、代理、端口占用、各下载源和 AI 接口（OpenAI、Anthropic、Gemini、DeepSeek）的连通性和耗时、config 里和默认值不同的项（过滤含 pass/token/secret/key/username 的行）、最近一次运行记录的最后 80 行。用户目录替换成 `~`。**不包含** `secrets.json` 和聊天内容。

去内容分两步，两边的规则要一样：

- `scrub_log`（只管运行记录）：去掉可能是内容的行，比如图片描述、AI 服务商退回来的原文，留下错误码和调用位置；一行最多 300 个字
- `redact`（整份报告）：去掉网址里的账号密码、`key=` / `token=` 之类的参数、`Bearer …`，和各家密钥的常见样子（`sk-`、`AIza`…）

## 工具箱自更新

从本仓库 `main` 分支取 `mac/easy-st.sh`（Windows 取 `windows/easy-st.ps1`），版本号 `EST_VERSION` **更新**、文件下完整了、语法检查通过才换上。先放在旁边的 `.new`，再改名换上，断电不会留下半个工具箱。

- 改了脚本要加版本号，不然装好的工具箱不会更新
- 只往新版本走：jsDelivr 发版后几个小时内还可能给旧文件，不能因此降级。重新运行安装命令时也一样
- 判断「下完整了」：Mac 脚本最后两行是 `main "$@"` 和 `exit`；Windows 脚本最后一行是 `# end of easy-st.ps1`。正好断在两个函数中间的半个文件，语法检查是能通过的
- bash 版用 `mv` 换文件，不能 `cp` 覆盖：bash 边读边跑，文件被就地改写后会读到错位的内容
- 换上新文件后这一次更新走的还是旧代码，所以迁移类的动作（比如日志级别）启动时也要做一遍

## 测试

`tests/unit.sh` 和 `tests/unit.ps1` 只加载脚本里的函数，逐个测：去密钥、备份、恢复、锁、换版本、自更新、不该删的不删。不联网，几秒钟跑完，修 bug 时先在这里加一条。`unit.ps1` 在 Mac、Linux 的 PowerShell 7 上也能跑，Windows 才有的几项会跳过。

`tests/smoke.sh`（Mac、Linux、Termux）和 `tests/smoke.ps1`（Windows）把真实安装走一遍：安装、启动、重复启动、发一句真的聊天给假的 AI 接口并确认它进不了记录和报告、备份恢复、接着装、真的换一次版本再退回、修复、卸载。安装目录带中文和空格。`EST_ANSWERS="y 1"` 让脚本依次代答问题，只给测试用。

CI 的环境没设 `LANG`，上面「文案」一节说的变量名问题在这里才测得出来，本机测要用 `env -i HOME="$HOME" PATH="$PATH" /bin/bash tests/smoke.sh`。CI 还会直接检查脚本里有没有变量后面紧跟非 ASCII 字符。

`EST_DESKTOP`、`EST_PROGRAMS` 让 Windows 的测试不碰真的桌面和开始菜单；真的开始菜单由 CI 里跑 README 命令的那一步检查。

本机有 Docker 的话，Linux 和 Termux 也能本地测：

```bash
docker run --rm -v "$PWD:/repo:ro" ubuntu:22.04 bash -c 'apt-get update -qq && apt-get install -y -qq curl ca-certificates python3 && bash /repo/tests/smoke.sh'
docker run --rm -v "$PWD:/repo:ro" termux/termux-docker:aarch64 bash -lc 'bash /repo/tests/smoke.sh'
docker run --rm -v "$PWD:/repo:ro" mcr.microsoft.com/powershell pwsh -NoProfile -File /repo/tests/unit.ps1
```

Termux 的容器不是真手机：测不到后台被杀、存储权限、自动打开浏览器。

## 文案

- 中文为主；系统语言不是中文时用英文。所有提示用 `t "中文" "English"` 这种成对写法。Termux 里 `LANG` 永远是英文，手机语言要用 `getprop` 问
- 面向完全的新手：说「黑色窗口」不说「终端」，说「聊天记录」不说「data 目录」
- 每个错误都以「下一步怎么做」结尾
- Mac 脚本里变量后面紧跟中文时一定写成 `${var}`：系统没设 UTF-8 时 bash 3.2 会把中文字节当成变量名的一部分（CI 不设 LANG，正好能测出来）
- Windows 脚本也一样要写 `${var}`：PowerShell 的变量名允许 Unicode 字母，`"$ver个"` 会被当成变量 `$ver个`。另外 `"$a:$b"` 会被当成驱动器写法，也要写成 `"${a}:$b"`

## Windows 版要注意的地方

下面都是实测踩过的坑。**中文用户名 + 英文系统**（系统 ANSI 编码不是 GBK）是最容易出事的组合，测试时把 `EST_HOME` 设成带中文和空格的路径。

- **入口**：见上面的「安装命令」，另给一个 `双击安装酒馆.bat`（`powershell -NoProfile -ExecutionPolicy Bypass -File easy-st.ps1 install`）。不用 `irm <url> | iex`：
  - `iex` 在用户自己的窗口里跑，脚本里一 `exit` 就把窗口关了，报错也看不到
  - 5.1 的 `irm` 遇到没写 charset 的响应会按 ISO-8859-1 解码，中文全乱
  - `irm` / `WebClient` 会走系统代理，代理软件关了但设置残留时直接下载失败；`curl.exe` 不读系统代理
- **文件编码**：`easy-st.ps1` 必须是带 BOM 的 UTF-8，否则 5.1 按 ANSI 读；自更新和安装时复制前都检查 BOM + 语法。`.bat` 是 CRLF、无 BOM，`chcp 65001` 之前只能有英文
- **PowerShell 版本**：兼容 5.1，别用 7 才有的语法；先设 `[Net.ServicePointManager]::SecurityProtocol = Tls12`。从 PowerShell 7 窗口里启动 `powershell.exe` 会继承 7 的 `PSModulePath`，5.1 就找不到 `Get-FileHash` 之类模块里的命令：启动时把 `\PowerShell\` 的路径去掉，哈希用 .NET 算
- **下载**：用 `curl.exe`（Win10 1803+ 自带），支持的话加 `--ssl-revoke-best-effort`（有些网络查不到证书吊销列表，会让所有 https 失败）；没有 curl 才退回 `Invoke-WebRequest`（设 `$ProgressPreference = 'SilentlyContinue'`，不然慢几十倍）。并行测速直接起几个 `curl.exe` 进程
- **系统自带的 `tar.exe` 不认 ANSI 编码以外的路径**（英文系统上 `C:\Users\张三` 会变成 `C:\Users\??`），压缩包里的中文文件名也一样。所以：
  - 酒馆的 `.tgz` 和 Mac 备份的 `.tar.gz` 用 npm 自带的 tar 库解（`node -e "require('<node>/node_modules/npm/node_modules/tar').x(...)"`），`tar.exe` 只做后备
  - Node 的 zip 用 .NET `ZipFile.ExtractToDirectory`
  - 备份用 .NET `ZipArchive` 一个个文件写（文件名一律 UTF-8），不用 `tar.exe` 也不用 `Compress-Archive`（慢、不能排除文件夹）
- **路径长度**：5.1 底下的 .NET 不认 260 字符以上的路径。角色名很长时聊天记录会超过，这时备份改用 npm 自带的 tar 库打成 `.tar.gz`。Node 的 zip 解到 `runtime\x` 这种短路径再整个改名；删 `node_modules` 用我们自己的 node（`fs.rmSync`），删 node 自己时用 `rd /s /q`
- **改名重试**：杀毒软件刚扫完的新文件夹会短暂被占用，`app.new → app` 这类改名要重试几次
- **运行中的文件删不掉**：酒馆开着时换不了 Node 和 app，所以 install 发现已安装且正在运行就让用户先关掉
- **桌面快捷方式**：桌面位置用 `[Environment]::GetFolderPath('Desktop')`（可能被 OneDrive 挪走）。**不用 `WScript.Shell`**：它按 ANSI 存路径，中文快捷方式名存不了，中文用户名会变成 `??`。做法是先写一个 80 字节的空 `.lnk` 文件头，再用 `Shell.Application` 的 `GetLink` 填内容（全程 Unicode）。快捷方式直接指向 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<安装目录>\easy-st.ps1" start|menu`，不经过 `.bat`：少一层 cmd，Ctrl+C 时不会再问「终止批处理操作吗(Y/N)?」。图标复制 `app\public\favicon.ico` 到安装目录，更新、退回时不会丢
- **判断「这一份」酒馆在运行**：`Get-CimInstance Win32_Process` 找命令行里有本安装的 `app\server.js` 的 node（所以启动时要用完整路径），再用 `Get-NetTCPConnection -State Listen` 查它的端口（失败时解析 `netstat -ano`）。启动窗口还一直占着 `.running` 文件，连点两次图标时第二个窗口靠它看出来
- **`rd` 的路径要加引号**：`cmd /c rd /s /q C:\a & b` 会被当成两条命令，删到别的文件夹去
- **带方括号的路径**：`-Path` 会把 `[ ]` 当通配符，一律用 `-LiteralPath`
- **选端口**：Hyper-V / WSL 会整段保留端口（常见 7900～8000），这些端口谁也监听不了但 `netstat` 里看不到，所以除了看监听列表，还要真的用 `TcpListener` 占一下试试
- **启动**：`node … 2>&1 | ForEach-Object { 显示; 写日志 }`，先把 `[Console]::OutputEncoding` 设成 UTF-8，不然 node 输出的中文路径会乱。`$ErrorActionPreference` 保持 `Continue`，否则 5.1 遇到 stderr 就抛异常
- **窗口一闪就没**：从快捷方式打开的窗口，脚本一结束就关。所以所有出错路径（`die` 和兜底的 `trap`）都要先「按回车键继续」
- **杀毒软件 / SmartScreen** 可能拦 `.bat`，README 里写清楚「更多信息 → 仍要运行」
- **输出符号**：Win10 老控制台字体没有 ✓ ▶，用 `√ × ! >>`
