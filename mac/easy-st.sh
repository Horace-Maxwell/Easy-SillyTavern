#!/bin/bash
#
# Easy SillyTavern · macOS / Linux / Android (Termux)
# 酒馆 SillyTavern 一键安装 / 启动 / 更新 / 备份 / 诊断
#
#   安装：bash -c "$(curl -fsSL <本文件的地址>)"
#   之后：双击桌面上的「酒馆 SillyTavern」启动，「酒馆工具箱」做更新、备份、诊断。
#         Linux 在应用菜单里找；手机上打开 Termux 输入 tavern、tavern-tools。
#
# 文件放在 mac/ 下是历史原因：装好的工具箱都从这个路径自更新，别搬走。
#
# 不需要 Homebrew、Xcode、管理员密码。所有东西都装在 ~/SillyTavern-Easy 里：
#   runtime/node   私有的 Node.js（按芯片和系统版本自动选；Termux 用 pkg 装的）
#   app/           SillyTavern 程序本体（更新时整个替换）
#   data/          聊天记录、角色卡、设置（更新时不动）
#   config.yaml    酒馆配置
#
# macOS 上只用系统自带的 bash 3.2、curl、tar、shasum，别加 bash 4 以后才有的写法。

set -u

EST_VERSION="0.5.0"
EST_REPO="${EST_REPO:-Horace-Maxwell/Easy-SillyTavern}"
EST_BRANCH="${EST_BRANCH:-main}"

EST_ISSUES="https://github.com/$EST_REPO/issues"

if [ "$(uname -s)" = Darwin ]; then
    PLATFORM=mac
elif [ "$(uname -o 2>/dev/null)" = Android ]; then
    PLATFORM=termux
else
    PLATFORM=linux
fi

# 写进快捷方式和用来查语法的 bash。Termux 上没有 /bin/bash
BASH_BIN=/bin/bash
[ -x "$BASH_BIN" ] || BASH_BIN="$BASH"

# 放快捷方式、诊断报告、卸载前备份的地方
default_desktop() {
    case "$PLATFORM" in
        mac) printf '%s' "$HOME/Desktop" ;;
        # 中文系统上桌面是 ~/桌面，要问系统
        linux) xdg-user-dir DESKTOP 2>/dev/null || printf '%s' "$HOME/Desktop" ;;
        # 手机上没有桌面。开了存储权限就放「下载」，用户在文件管理器里看得到
        termux) if [ -d "$HOME/storage/downloads" ]; then printf '%s' "$HOME/storage/downloads"; else printf '%s' "$HOME"; fi ;;
    esac
}

EST_HOME="${EST_HOME:-$HOME/SillyTavern-Easy}"
EST_DESKTOP="${EST_DESKTOP:-$(default_desktop)}"
NODE_DIR="$EST_HOME/runtime/node"
# Termux 用 pkg 装的 Node.js，官方编译的跑不了（安卓的 C 库不一样）
[ "$PLATFORM" = termux ] && NODE_DIR="${PREFIX:-/data/data/com.termux/files/usr}"
NOGIT_DIR="$EST_HOME/runtime/nogit"
APP_DIR="$EST_HOME/app"
DATA_DIR="$EST_HOME/data"
CONFIG="$EST_HOME/config.yaml"
LOG_DIR="$EST_HOME/logs"
BACKUP_DIR="$EST_HOME/backups"
STATE="$EST_HOME/state.env"
SELF="$EST_HOME/easy-st.sh"
MARKER="$EST_HOME/.easy-sillytavern"
RUN_INFO="$EST_HOME/run.info"
NODE="$NODE_DIR/bin/node"
NPM="$NODE_DIR/bin/npm"

PORT_FIRST=8000
PORT_LAST=8019
# 酒馆运行时会按需下载的分词器，提前放进缓存，免得国内网络第一次用时卡住
TOKENIZERS="deepseek qwen2 nemo command-r command-a"

export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

# ---------------------------------------------------------------- 输出 ---

detect_lang() {
    local v="${EST_LANG:-}"
    if [ -z "$v" ]; then
        case "$PLATFORM" in
            mac) v="$(defaults read -g AppleLocale 2>/dev/null)" ;;
            # Termux 里 LANG 永远是 en_US，手机的语言要问安卓
            termux) v="$(getprop persist.sys.locale 2>/dev/null)"
                    [ -n "$v" ] || v="$(getprop ro.product.locale 2>/dev/null)" ;;
        esac
    fi
    printf '%s' "${v:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
}

case "$(detect_lang)" in
    zh*|*zh_*|*zh-*) EST_LANG=zh ;;
    *) EST_LANG=en ;;
esac

# t "中文" "English"：按系统语言挑一句
t() { if [ "$EST_LANG" = zh ]; then printf '%s' "$1"; else printf '%s' "${2:-$1}"; fi; }

if [ -t 1 ]; then
    C_R=$'\033[31m'; C_G=$'\033[32m'; C_Y=$'\033[33m'; C_B=$'\033[36m'; C_D=$'\033[2m'; C_0=$'\033[0m'
else
    C_R=; C_G=; C_Y=; C_B=; C_D=; C_0=
fi
CURRENT_STEP="start"
step() { CURRENT_STEP="${2:-$1}"; printf '\n%s▶ %s%s\n' "$C_B" "$(t "$1" "${2:-}")" "$C_0"; }
info() { printf '  %s\n' "$(t "$1" "${2:-}")"; }
ok()   { printf '  %s✓ %s%s\n' "$C_G" "$(t "$1" "${2:-}")" "$C_0"; }
warn() { printf '  %s! %s%s\n' "$C_Y" "$(t "$1" "${2:-}")" "$C_0"; }
err()  { printf '  %s✗ %s%s\n' "$C_R" "$(t "$1" "${2:-}")" "$C_0"; }

pause() {
    [ -t 0 ] || return 0
    printf '\n  %s' "$(t "按回车键继续……" "Press Enter to continue...")"
    read -r _ || true
}

# 「酒馆工具箱」在这个系统上怎么打开
toolbox_hint() {
    if [ "$PLATFORM" = termux ]; then
        t "输入 tavern-tools 打开工具箱" "Run tavern-tools to open the toolbox"
    else
        t "打开「酒馆工具箱」" "Open the toolbox"
    fi
}

die() {
    err "$@"
    # 手机上截图常常截不全，直接打一段能复制的诊断信息
    [ "$PLATFORM" = termux ] && termux_diag_block && DIAG_SHOWN=1
    # 第一次安装失败时工具箱还不存在，不能叫用户去开它
    if setup_done; then
        printf '\n  %s\n' "$(t "$(toolbox_hint)，选「诊断」，把生成的报告发给帮你的人。" \
            "$(toolbox_hint), choose Diagnose, and send the report to whoever helps you.")"
    else
        printf '\n  %s\n  %s\n' "$(t "可以再运行一次安装命令，已经装好的部分会跳过。" \
            "You can run the install command again; finished steps are skipped.")" \
            "$(t "还不行的话，把这个窗口截图发给帮你的人，或者发到：" \
            "If it still fails, send a screenshot of this window to whoever helps you, or post it at:") $EST_ISSUES"
    fi
    pause
    exit 1
}

# 能不能问用户问题。EST_ANSWERS="1 y" 是给自动测试用的：依次代答，不用真的敲键盘
has_input() { [ -n "${EST_ANSWERS:-}" ] || [ -t 0 ]; }

read_reply() {
    if [ -n "${EST_ANSWERS:-}" ]; then
        REPLY_TEXT="${EST_ANSWERS%% *}"
        case "$EST_ANSWERS" in
            *" "*) EST_ANSWERS="${EST_ANSWERS#* }" ;;
            *) EST_ANSWERS="" ;;
        esac
        return 0
    fi
    read -r REPLY_TEXT || REPLY_TEXT=""
}

# ask "问题" "question" 默认值(y/n)：返回 0 表示「是」。非交互时用默认值。
ask() {
    local def="${3:-y}" hint
    if [ -z "${EST_ANSWERS:-}" ]; then
        if [ "${EST_YES:-}" = 1 ]; then [ "$def" = y ]; return; fi
        if [ ! -t 0 ]; then [ "$def" = y ]; return; fi
    fi
    if [ "$def" = y ]; then hint="[Y/n]"; else hint="[y/N]"; fi
    printf '  %s %s ' "$(t "$1" "$2")" "$hint"
    read_reply
    case "$REPLY_TEXT" in
        [Yy]*|是*|好*|要*) return 0 ;;
        [Nn]*|否*|不*) return 1 ;;
        *) [ "$def" = y ] ;;
    esac
}

# --------------------------------------------------------------- 状态 ---

state_get() { [ -f "$STATE" ] && sed -n "s/^$1=//p" "$STATE" | tail -n 1; }
state_set() {
    mkdir -p "$EST_HOME"
    # 整个写好再换上：中途断电、硬盘满时，原来的记录还在
    { [ -f "$STATE" ] && grep -v "^$1=" "$STATE"; printf '%s=%s\n' "$1" "$2"; } > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
}

# 临时文件都放在一个文件夹里，退出时（包括中途失败）一起删掉，不在系统里留几十 MB 的垃圾。
# 结果在 TMP_NEW 里，不用 $(…) 取：子进程里记下的东西外面看不到
WORK_TMP=""
new_tmp() {
    [ -n "$WORK_TMP" ] || WORK_TMP="$(mktemp -d)" || die "建不了临时文件夹，硬盘可能满了。" "Could not create a temporary folder; the disk may be full."
    TMP_NEW="$(mktemp -d "$WORK_TMP/XXXXXX")" || die "建不了临时文件夹，硬盘可能满了。" "Could not create a temporary folder; the disk may be full."
}

is_installed() { [ -x "$NODE" ] && [ -f "$APP_DIR/server.js" ] && [ -f "$CONFIG" ]; }
# 安装走完了最后一步。v0.1.0 不记 SETUP，看它写过的 SHORTCUTS
setup_done() { is_installed && { [ "$(state_get SETUP)" = "done" ] || [ -n "$(state_get SHORTCUTS)" ]; }; }
st_version() { sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$APP_DIR/package.json" 2>/dev/null | head -n 1; }

# -------------------------------------------------------- 系统检测 ---

# 剩余空间（MB）。查不到就留空，安装时跳过这一项检查，而不是整个退出。
# 有的手机上 Termux 找到的是系统自带的 /bin/df，跑起来直接报错、什么也不输出，
# 以前这里会变成「/ 1024」，安装一开头就退出了。
detect_free_mb() {
    local kb="" bin cands="df"
    [ "$PLATFORM" = termux ] && cands="${PREFIX:-/data/data/com.termux/files/usr}/bin/df df"
    for bin in $cands; do
        if [ "$bin" != df ] && [ ! -x "$bin" ]; then continue; fi
        kb="$("$bin" -Pk "$HOME" 2>/dev/null | awk 'NR==2 {print $4}')"
        case "$kb" in ''|*[!0-9]*) kb="" ;; *) DF_BIN="$bin"; break ;; esac
    done
    if [ -z "$kb" ]; then
        # GNU stat：可用块数 × 块大小。只认「两个正整数」（macOS 的 stat 不认 -c，会吐别的东西），否则留空
        kb="$(stat -f -c '%a %S' "$HOME" 2>/dev/null | awk 'NF == 2 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ && $2 > 0 {printf "%d", $1 * $2 / 1024}')"
        case "$kb" in ''|*[!0-9]*) kb="" ;; *) DF_BIN="stat" ;; esac
    fi
    if [ -n "$kb" ]; then FREE_MB=$(( kb / 1024 )); else FREE_MB=""; fi
}

detect_system() {
    DF_BIN=""
    detect_free_mb
    UNSUPPORTED=""
    HAS_CLT=1
    ROSETTA=0
    case "$PLATFORM" in
        mac) detect_mac ;;
        linux) detect_linux ;;
        termux) detect_termux ;;
    esac
}

detect_mac() {
    NODE_OS=darwin
    MACHINE="$(t "这台 Mac" "this Mac")"
    MAC_VER="$(sw_vers -productVersion 2>/dev/null)"
    MAC_MAJOR="${MAC_VER%%.*}"
    MAC_MINOR="$(printf '%s' "$MAC_VER" | cut -d. -f2)"
    [ -n "$MAC_MINOR" ] || MAC_MINOR=0
    # 用 hw.optional.arm64 而不是 uname -m：终端开了 Rosetta 时 uname 会说 x86_64
    if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then ARCH=arm64; else ARCH=x64; fi
    ROSETTA="$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)"
    if xcode-select -p >/dev/null 2>&1; then HAS_CLT=1; else HAS_CLT=0; fi
    SYS_DESC="macOS $MAC_VER · $( [ "$ARCH" = arm64 ] && t "Apple 芯片" "Apple silicon" || t "Intel 芯片" "Intel" )"

    # Node.js 各大版本支持的最低 macOS；酒馆要求 Node 20 以上
    if [ "$MAC_MAJOR" -ge 14 ] || { [ "$MAC_MAJOR" -eq 13 ] && [ "$MAC_MINOR" -ge 5 ]; }; then
        NODE_MAJOR=24
    elif [ "$MAC_MAJOR" -ge 11 ]; then
        NODE_MAJOR=22
    elif [ "$MAC_MAJOR" -eq 10 ] && [ "$MAC_MINOR" -ge 15 ]; then
        NODE_MAJOR=20
    else
        NODE_MAJOR=""
        UNSUPPORTED="$(t "这台 Mac 的系统太旧了（${MAC_VER}），酒馆最低需要 macOS 10.15。" \
            "macOS $MAC_VER is too old; SillyTavern needs macOS 10.15 or newer.")"
    fi
}

detect_linux() {
    NODE_OS=linux
    MACHINE="$(t "这台电脑" "this computer")"
    local machine distro glibc
    machine="$(uname -m)"
    distro="$(. /etc/os-release 2>/dev/null; printf '%s' "${PRETTY_NAME:-Linux}")"
    SYS_DESC="$distro · $machine"
    case "$machine" in
        x86_64|amd64)  ARCH=x64;    NODE_MAJOR=24 ;;
        aarch64|arm64) ARCH=arm64;  NODE_MAJOR=24 ;;
        # Node.js 24 起没有 32 位 ARM 版了（比如 32 位系统的树莓派）
        armv7l|armv8l) ARCH=armv7l; NODE_MAJOR=22 ;;
        *) ARCH="$machine"; NODE_MAJOR=""
           UNSUPPORTED="$(t "Node.js 没有 $machine 版本，这台电脑装不了酒馆。" "Node.js has no $machine build.")" ;;
    esac
    # 官方的 Node.js 要 glibc 2.28 以上；Alpine 这类 musl 系统跑不了
    glibc="$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}')"
    if [ -z "$glibc" ]; then
        UNSUPPORTED="$(t "这个系统不是 glibc 的（比如 Alpine），官方 Node.js 跑不了。请换 Ubuntu、Debian、Fedora 这类系统。" \
            "This system does not use glibc (Alpine, for example), so the official Node.js cannot run.")"
    elif ! awk -v v="$glibc" 'BEGIN { split(v, a, "."); exit !(a[1] > 2 || (a[1] == 2 && a[2] >= 28)) }'; then
        UNSUPPORTED="$(t "这个系统太旧了（glibc ${glibc}），Node.js 最低需要 glibc 2.28，比如 Ubuntu 20.04、Debian 10。" \
            "glibc $glibc is too old; Node.js needs 2.28 or newer (Ubuntu 20.04, Debian 10).")"
    fi
    command -v curl >/dev/null 2>&1 || UNSUPPORTED="$(t "还没有 curl。先在终端里运行 sudo apt install curl（Fedora 用 dnf，Arch 用 pacman），再重新安装。" \
        "curl is missing. Run sudo apt install curl (dnf on Fedora, pacman on Arch), then try again.")"
}

detect_termux() {
    NODE_OS=android
    NODE_MAJOR=termux
    MACHINE="$(t "这台手机" "this phone")"
    ARCH="$(uname -m)"
    # Termux 0.118 起会告诉我们自己的版本和安装来源（F_DROID / GITHUB / GOOGLE_PLAY_STORE）
    TERMUX_SRC="${TERMUX_APK_RELEASE:-unknown}"
    SYS_DESC="Android $(getprop ro.build.version.release 2>/dev/null) · $ARCH · Termux ${TERMUX_VERSION:-?} ($TERMUX_SRC)"
}

# 装的是 Google Play 上的 Termux，或者老得不报版本号的 Termux：先提醒，不拦着
termux_source_hint() {
    case "${TERMUX_APK_RELEASE:-}" in
        *GOOGLE_PLAY*)
            warn "你装的是 Google Play 上的 Termux（实验版，缺功能），经常装不上。建议卸掉，换 F-Droid 或 GitHub 上的版本再装。" \
                "This is the Google Play build of Termux (experimental, missing features) and often fails. Reinstall Termux from F-Droid or GitHub."
            info "F-Droid：https://f-droid.org/packages/com.termux/    GitHub：https://github.com/termux/termux-app/releases" ;;
        "")
            warn "这个 Termux 版本很旧（0.118 以前）。装不上的话，先换 F-Droid 或 GitHub 上的新版 Termux。" \
                "This Termux is very old (before 0.118). If the install fails, get the current Termux from F-Droid or GitHub." ;;
    esac
}

# 手机上装不上时打印的一段诊断信息：哪一步、什么手机、哪个 Termux、df / Node / 下载源、连不连得上
DIAG_SHOWN=""
termux_diag_block() {
    local mirror u line
    mirror="$(readlink "${PREFIX:-}/etc/termux/chosen_mirrors" 2>/dev/null)"
    [ -n "$mirror" ] || mirror="$(grep -h '^deb ' "${PREFIX:-}/etc/apt/sources.list" "${PREFIX:-}"/etc/apt/sources.list.d/*.list 2>/dev/null | head -n 1)"
    printf '\n  %s\n' "$(t "----- 诊断信息（长按选中，复制这一段发给帮你的人）-----" "----- Diagnostics (long-press to copy and send this block) -----")"
    printf '  Easy SillyTavern %s  step=%s\n' "$EST_VERSION" "$CURRENT_STEP"
    printf '  Android %s  arch=%s  termux=%s (%s)\n' "$(getprop ro.build.version.release 2>/dev/null)" "$(uname -m)" "${TERMUX_VERSION:-?}" "${TERMUX_APK_RELEASE:-unknown}"
    printf '  free=%sMB  via=%s  path_df=%s  shell=%s\n' "${FREE_MB:-?}" "${DF_BIN:-none}" "$(command -v df 2>/dev/null || echo none)" "${BASH_VERSION:-?}"
    printf '  node=%s  mirror=%s\n' "$([ -x "${NODE:-}" ] && "$NODE" -v 2>/dev/null || echo none)" "${mirror:-?}"
    for u in https://packages-cf.termux.dev https://registry.npmmirror.com/sillytavern/latest https://registry.npmjs.org/sillytavern/latest; do
        line="$(curl -s -o /dev/null -r 0-0 --connect-timeout 5 --max-time 8 -w '%{http_code} %{time_total}s' "$u" 2>/dev/null)"
        printf '  %s %s\n' "$u" "${line:-fail}"
    done
    printf '  %s\n' "-----------------------------------------------------"
}

# ---------------------------------------------------------- 代理检测 ---

# 读「系统设置 → 网络 → 代理」（Clash、Surge 等开了「系统代理」就会写在这里）。
# 终端里的程序默认不走系统代理，这里把它找出来，并确认代理软件真的开着。
detect_proxy() {
    # 上一次是我们自己设进环境变量的话先清掉，重新看：工具箱开着的时候，代理软件可能已经关了
    if [ -n "${PROXY_SET:-}" ]; then
        unset http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY no_proxy NO_PROXY
        PROXY_SET=""
    fi
    PROXY_DEAD=""
    PROXY_URL=""
    PROXY_SRC=""
    # curl 认没写 http:// 的地址，酒馆和 npm 不认，所以环境变量里的也要补上
    local v
    for v in http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY; do
        case "${!v:-}" in ''|*://*) ;; *) export "$v=http://${!v}" ;; esac
    done
    if [ -n "${https_proxy:-${HTTPS_PROXY:-${all_proxy:-${ALL_PROXY:-}}}}" ]; then
        PROXY_URL="${https_proxy:-${HTTPS_PROXY:-${all_proxy:-${ALL_PROXY:-}}}}"
        PROXY_SRC="env"
        return 0
    fi
    [ "$(state_get PROXY)" = off ] && return 0
    [ "$PLATFORM" = mac ] || return 0

    local dump host port kind
    dump="$(scutil --proxy 2>/dev/null)" || return 0
    get() { printf '%s\n' "$dump" | awk -v k="$1" '$1 == k {print $3; exit}'; }
    if [ "$(get HTTPSEnable)" = 1 ]; then
        host="$(get HTTPSProxy)"; port="$(get HTTPSPort)"; kind=http
    elif [ "$(get HTTPEnable)" = 1 ]; then
        host="$(get HTTPProxy)"; port="$(get HTTPPort)"; kind=http
    elif [ "$(get SOCKSEnable)" = 1 ]; then
        host="$(get SOCKSProxy)"; port="$(get SOCKSPort)"; kind=socks5
    else
        return 0
    fi
    [ -n "$host" ] && [ -n "$port" ] || return 0
    # 代理软件关了但系统代理没清掉时，所有连接都会失败，这种情况当作没有代理
    if ! nc -z -G 2 "$host" "$port" >/dev/null 2>&1; then
        PROXY_DEAD="$kind://$host:$port"
        return 0
    fi
    PROXY_URL="$kind://$host:$port"
    PROXY_SRC=system
}

# 代理地址里可能带账号密码，屏幕和诊断报告上都不显示
safe_url() { printf '%s' "$1" | sed 's#//[^/[:space:]]*@#//***@#g'; }

# 诊断报告里的每一行都过一遍：去掉代理和网址里的账号密码、像密钥的东西。
# 酒馆自己会把代理地址原样写进运行记录，AI 服务商报错时也常把密钥的一部分写回来
redact() {
    # 一行一行地出，不然启动时屏幕上半天没动静。Mac 的 sed 用 -l，别的用 -u
    local each=-u
    [ "$PLATFORM" = mac ] && each=-l
    sed "$each" -E -e 's#//[^/[:space:]]*@#//***@#g' \
        -e 's#(sk|pk|rk|gsk|xai|hf|nvapi|pplx)[-_][A-Za-z0-9_*-]{12,}#***#g' -e 's#AIza[A-Za-z0-9_-]{20,}#***#g' \
        -e 's#([Bb]earer)[[:space:]]+[^[:space:]"]+#\1 ***#g' \
        -e 's#([?&]([a-zA-Z_-]*)(key|token|secret|password)=)[^&[:space:]"]*#\1***#g'
}

# 运行记录里可能夹着内容的行去掉：图片描述、AI 服务商退回来的原文。留下查问题要用的错误码和调用位置
scrub_log() {
    awk '
        /[Cc]aption/ { next }
        /^[[:space:]]+at / { print; next }
        /^[[:space:]]+(code|errno|syscall|address|port|hostname|host|status|statusText|type|name|path|requireStack):/ { print; next }
        /^[[:space:]]+[\047"`]/ { next }
        /^[[:space:]]+[A-Za-z_$][A-Za-z0-9_$]*:/ { next }
        { if (length($0) > 300) print substr($0, 1, 300) " ..."; else print }'
}

apply_proxy() {
    if [ -n "$PROXY_URL" ] && [ "$PROXY_SRC" = system ]; then
        export http_proxy="$PROXY_URL" https_proxy="$PROXY_URL" all_proxy="$PROXY_URL"
        export HTTP_PROXY="$PROXY_URL" HTTPS_PROXY="$PROXY_URL" ALL_PROXY="$PROXY_URL"
        export no_proxy="localhost,127.0.0.1,::1" NO_PROXY="localhost,127.0.0.1,::1"
        PROXY_SET=1
    fi
}

# ---------------------------------------------------------- 网络选源 ---

# 并行探测一组地址，打印最快能连上的那个；都连不上就什么都不打印
pick_fastest() {
    local tmp i=0 u code tm best="" best_t=999
    tmp="$(mktemp -d)"
    for u in "$@"; do
        ( curl -s -o /dev/null -r 0-0 --connect-timeout 5 --max-time 8 \
              -w '%{http_code} %{time_total}\n' "$u" > "$tmp/$i" 2>/dev/null ) &
        i=$((i + 1))
    done
    wait
    i=0
    for u in "$@"; do
        read -r code tm < "$tmp/$i" 2>/dev/null || code=000
        case "$code" in
            2*|3*)
                if awk -v a="$tm" -v b="$best_t" 'BEGIN { exit !(a < b) }'; then best="$u"; best_t="$tm"; fi ;;
        esac
        i=$((i + 1))
    done
    rm -rf "$tmp"
    printf '%s' "$best"
}

choose_sources() {
    step "检测网络，挑最快的下载源" "Checking the network and picking the fastest mirrors"
    detect_proxy
    if [ -n "$PROXY_URL" ]; then
        ok "发现代理 $(safe_url "$PROXY_URL")，下载会走代理" "Using proxy $(safe_url "$PROXY_URL")"
    elif [ -n "${PROXY_DEAD:-}" ]; then
        warn "系统代理设置成了 $(safe_url "$PROXY_DEAD")，但它没在运行，先不走代理" \
            "System proxy $(safe_url "$PROXY_DEAD") is set but not running; ignoring it"
    fi
    apply_proxy

    local npm_official="https://registry.npmjs.org" npm_cn="https://registry.npmmirror.com"
    local winner
    winner="$(pick_fastest "$npm_official/sillytavern/latest" "$npm_cn/sillytavern/latest")"
    if [ -z "$winner" ] && [ -n "$PROXY_URL" ]; then
        # 代理软件开着但线路断了（比如节点过期）：国内镜像不走代理也连得上
        warn "走代理连不上，改成不走代理再试一次" "Nothing answers through the proxy; trying again without it"
        unset http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY
        PROXY_SET=""
        winner="$(pick_fastest "$npm_official/sillytavern/latest" "$npm_cn/sillytavern/latest")"
        [ -n "$winner" ] || die "连不上网络，走不走代理都不行。请检查网络和代理软件（$(safe_url "$PROXY_URL")）后重试。" \
            "No network, with or without the proxy ($(safe_url "$PROXY_URL")). Check your connection and your proxy app, then try again."
    fi
    case "$winner" in
        "$npm_official"*) NPM_REGISTRY="$npm_official"; NPM_FALLBACK="$npm_cn"; REGION=global ;;
        "$npm_cn"*)       NPM_REGISTRY="$npm_cn"; NPM_FALLBACK="$npm_official"; REGION=cn ;;
        *) die "连不上网络（npm 官方源和国内镜像都打不开）。请检查网络后重试。" \
               "No network: neither npmjs.org nor npmmirror.com is reachable." ;;
    esac

    local node_official="https://nodejs.org/dist" node_cn="https://cdn.npmmirror.com/binaries/node"
    if [ "$REGION" = cn ]; then NODE_MIRRORS="$node_cn $node_official"; else NODE_MIRRORS="$node_official $node_cn"; fi

    # GitHub 上的小文件：国内优先走 jsDelivr
    if [ "$REGION" = cn ]; then
        GH_ROUTES="jsd-fastly jsd raw"
    else
        GH_ROUTES="raw jsd jsd-fastly"
    fi
    if [ "$REGION" = cn ]; then
        ok "使用国内镜像（npmmirror）" "Using China mirrors (npmmirror)"
    else
        ok "使用官方源" "Using official sources"
    fi
    state_set REGION "$REGION"
}

# gh_urls 仓库 版本 文件路径：按 GH_ROUTES 的顺序列出这个文件的几个下载地址
gh_urls() {
    local repo="$1" ref="$2" path="$3" r
    for r in $GH_ROUTES; do
        case "$r" in
            raw)        printf '%s\n' "https://raw.githubusercontent.com/$repo/$ref/$path" ;;
            jsd)        printf '%s\n' "https://cdn.jsdelivr.net/gh/$repo@$ref/$path" ;;
            jsd-fastly) printf '%s\n' "https://fastly.jsdelivr.net/gh/$repo@$ref/$path" ;;
        esac
    done
}

# fetch 目标文件 地址1 地址2 …：依次尝试，成功一个就停
fetch() {
    local dest="$1" u
    shift
    for u in "$@"; do
        [ -n "$u" ] || continue
        rm -f "$dest.part"
        # 30 秒内几乎没数据就放弃：国内网络常见「连上了但不给数据」，不设这个会一直卡着
        if curl -fL --proto '=https' --connect-timeout 10 --retry 2 --retry-delay 2 --speed-time 30 --speed-limit 1000 \
                --progress-bar -o "$dest.part" "$u"; then
            mv "$dest.part" "$dest"
            return 0
        fi
        warn "这个地址下载失败，换一个：$u" "Download failed, trying next: $u"
    done
    rm -f "$dest.part"
    return 1
}

# 小文件静默下载
fetch_quiet() {
    local dest="$1" u
    shift
    for u in "$@"; do
        [ -n "$u" ] || continue
        if curl -fsSL --proto '=https' --connect-timeout 8 --max-time 60 --speed-time 15 --speed-limit 100 -o "$dest.part" "$u" 2>/dev/null; then
            mv "$dest.part" "$dest"
            return 0
        fi
    done
    rm -f "$dest.part"
    return 1
}

# --------------------------------------------------------- 安装 Node ---

# 打印能用的 Node.js 的大版本。npm 的文件被杀毒软件删过也算不能用，要重新下载
node_major_installed() {
    [ -x "$NODE" ] && [ -f "$NODE_DIR/lib/node_modules/npm/bin/npm-cli.js" ] &&
        "$NODE" -p 'process.versions.node.split(".")[0]' 2>/dev/null
}

sha256_of() {
    if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1"; else sha256sum "$1"; fi | awk '{print $1}'
}

# Termux 的软件包要先 upgrade，不然新包和旧的系统库对不上，node 一启动就报错
install_node_termux() {
    [ -x "$NODE" ] && "$NODE" -v >/dev/null 2>&1 && {
        ok "已经有 Node.js $("$NODE" -v)，跳过" "Node.js $("$NODE" -v) already installed"
        return 0
    }
    info "用 Termux 自带的 pkg 安装 Node.js（几分钟，看网速）" "Installing Node.js with pkg (a few minutes)"
    export DEBIAN_FRONTEND=noninteractive
    pkg upgrade -y -o Dpkg::Options::=--force-confold && pkg install -y nodejs-lts \
        || die "Node.js 装不上。试试运行 termux-change-repo 换个下载源，再重新安装。" \
               "Could not install Node.js. Run termux-change-repo to pick another mirror, then try again."
    "$NODE" -v >/dev/null 2>&1 || die "Node.js 装好了但运行不了。" "Node.js was installed but does not run."
    ok "Node.js $("$NODE" -v) 安装完成" "Node.js $("$NODE" -v) installed"
}

# keep_node 中文 英文：装不了新的 Node.js。手上那份还能用就接着用，不能用才停下来
keep_node() {
    if [ "$(node_major_installed)" = "$NODE_MAJOR" ]; then
        warn "Node.js 这次没更新成，先用现在的 $("$NODE" -v)" "Could not update Node.js this time; keeping $("$NODE" -v)"
        return 0
    fi
    die "$1" "$2"
}

install_node() {
    step "准备 Node.js（酒馆的运行环境）" "Setting up Node.js"
    if [ "$PLATFORM" = termux ]; then
        install_node_termux
        return
    fi

    local tmp base ver="" file
    new_tmp; tmp="$TMP_NEW"
    for base in $NODE_MIRRORS; do
        # index.json 一行一个版本，从新到旧排
        if fetch_quiet "$tmp/index.json" "$base/index.json"; then
            ver="$(grep -o "\"version\":\"v$NODE_MAJOR\.[0-9.]*\"" "$tmp/index.json" | head -n 1 | cut -d'"' -f4)"
            [ -n "$ver" ] && break
        fi
    done
    if [ -z "$ver" ]; then
        keep_node "查不到 Node.js 的版本列表，网络可能不稳定，请稍后重试。" "Could not get the Node.js version list."
        return
    fi
    # 同一个大版本里也要跟着更新：Node.js 的安全修复都在小版本里
    if [ "$(node_major_installed)" = "$NODE_MAJOR" ] && ! version_gt "${ver#v}" "$("$NODE" -p process.versions.node)"; then
        ok "已经有 Node.js $("$NODE" -v)，跳过" "Node.js $("$NODE" -v) already installed"
        return 0
    fi

    file="node-$ver-$NODE_OS-$ARCH.tar.gz"
    info "下载 Node.js ${ver}（${ARCH}，约 50 MB）" "Downloading Node.js $ver ($ARCH, ~50 MB)"
    local want have="" got=""
    for base in $NODE_MIRRORS; do
        # 校验不通过也换下一个源：可能只是这个源的文件坏了
        if fetch "$tmp/$file" "$base/$ver/$file" && fetch_quiet "$tmp/SHASUMS256.txt" "$base/$ver/SHASUMS256.txt"; then
            want="$(awk -v f="$file" '$2 == f {print $1}' "$tmp/SHASUMS256.txt")"
            have="$(sha256_of "$tmp/$file")"
            if [ -n "$want" ] && [ "$want" = "$have" ]; then got=1; break; fi
            warn "校验不通过，换一个下载源" "Checksum mismatch, trying another mirror"
        fi
    done
    if [ -z "$got" ]; then
        if [ -n "$have" ]; then
            keep_node "Node.js 安装包校验不通过（文件可能下坏了），请重试。" "Node.js checksum mismatch."
        else
            keep_node "Node.js 下载失败，请检查网络后重试。" "Node.js download failed."
        fi
        return
    fi

    mkdir -p "$EST_HOME/runtime"
    rm -rf "$NODE_DIR.new"
    mkdir -p "$NODE_DIR.new"
    # 先在旁边解开、跑一下，确认能用再换掉旧的
    if ! tar -xzf "$tmp/$file" -C "$NODE_DIR.new" --strip-components 1; then
        rm -rf "$NODE_DIR.new"
        keep_node "Node.js 解压失败，硬盘可能满了。" "Failed to unpack Node.js; the disk may be full."
        return
    fi
    if ! "$NODE_DIR.new/bin/node" -v >/dev/null 2>&1; then
        rm -rf "$NODE_DIR.new"
        keep_node "Node.js 装好了但运行不了。" "Node.js was installed but does not run."
        return
    fi
    rm -rf "$NODE_DIR"
    mv "$NODE_DIR.new" "$NODE_DIR" || die "Node.js 放不进安装文件夹。" "Could not put Node.js in place."
    ok "Node.js $("$NODE" -v) 安装完成" "Node.js $("$NODE" -v) installed"
}

# ------------------------------------------------------ 安装 SillyTavern ---

# 只用我们自己的 npm 配置和缓存，避开用户 ~/.npmrc 里可能的怪设置和 sudo 留下的权限问题
npm_env() {
    mkdir -p "$EST_HOME/runtime"
    printf 'registry=%s\nfund=false\naudit=false\nupdate-notifier=false\nfetch-timeout=60000\n' "$NPM_REGISTRY" > "$EST_HOME/runtime/npmrc"
    export NPM_CONFIG_USERCONFIG="$EST_HOME/runtime/npmrc"
    export NPM_CONFIG_CACHE="$EST_HOME/runtime/npm-cache"
    export PATH="$NODE_DIR/bin:$PATH"
}

# 从 npm 的回应里挑最新的、这台电脑的 Node.js 跑得动的正式版。
# 旧系统只能用旧 Node.js，酒馆哪天提高了要求，这些电脑要留在还能跑的版本上，不能装坏
ST_PICK='
    let s = ""; process.stdin.on("data", c => s += c).on("end", () => {
        const j = JSON.parse(s), have = +process.versions.node.split(".")[0];
        const need = v => +(((v.engines && v.engines.node) || "").match(/\d+/) || [0])[0];
        const num = v => v.version.split(".").map(Number);
        const best = (j.versions ? Object.values(j.versions) : [j])
            .filter(v => !v.version.includes("-") && need(v) <= have)
            .sort((a, b) => num(b)[0] - num(a)[0] || num(b)[1] - num(a)[1] || num(b)[2] - num(a)[2])[0];
        if (!best) process.exit(1);
        console.log(best.version, best.dist.tarball, best.dist.integrity);
    });'

# 打印 "版本 下载地址 完整性校验值"。先看 latest，不合适再翻全部版本
st_latest_meta() {
    local reg doc json
    for reg in "$NPM_REGISTRY" "$NPM_FALLBACK"; do
        for doc in sillytavern/latest sillytavern; do
            json="$(curl -fsSL --connect-timeout 8 --max-time 60 "$reg/$doc" 2>/dev/null)" || continue
            printf '%s' "$json" | "$NODE" -e "$ST_PICK" 2>/dev/null && return 0
        done
    done
    return 1
}

verify_integrity() {
    "$NODE" -e '
        const [file, sri] = process.argv.slice(1);
        const i = sri.indexOf("-");
        const h = require("crypto").createHash(sri.slice(0, i)).update(require("fs").readFileSync(file)).digest("base64");
        process.exit(h === sri.slice(i + 1) ? 0 : 1);' "$1" "$2"
}

# 程序文件还全不全（粗查）：杀毒软件删过文件、硬盘满时更新到一半，都会缺东西
app_healthy() {
    [ -d "$APP_DIR/node_modules" ] && (cd "$APP_DIR" && "$NODE" -e 'require.resolve("express")') >/dev/null 2>&1
}

# 酒馆里有两样东西是用户装的，却放在程序文件夹里：点「Install for all users」装的扩展，和服务器插件。
# keep_addons 旧程序 新程序：把旧程序里有、新程序里没有的带过去。更新会换掉整个程序文件夹，不带就没了
ADDON_DIRS="public/scripts/extensions/third-party plugins"
keep_addons() {
    local dir item name
    for dir in $ADDON_DIRS; do
        [ -d "$1/$dir" ] || continue
        mkdir -p "$2/$dir" || return 1
        for item in "$1/$dir"/*; do
            [ -e "$item" ] || continue
            name="$(basename "$item")"
            [ -e "$2/$dir/$name" ] && continue
            # 先复制成临时名字再改名，复制到一半断了不会留下半个扩展
            rm -rf "${2:?}/${dir:?}/.${name:?}.part"
            cp -R "$item" "$2/$dir/.$name.part" && mv "$2/$dir/.$name.part" "$2/$dir/$name" || return 1
            [ "$dir" = plugins ] && [ ! -d "$item" ] || info "保留你装的扩展：$name" "Kept your extension: $name"
        done
    done
}

# 0.4.0 以前的工具箱更新时不会带上这些扩展。ADDONS 记着「哪个版本的扩展已经带齐了」：
# 和现在的版本对不上，说明上次换版本的是旧工具箱，就从上一个版本里捡回来
rescue_addons() {
    local ver
    ver="$(st_version)"
    if [ -z "$ver" ] || [ "$(state_get ADDONS)" = "$ver" ]; then return 0; fi
    if [ -d "$APP_DIR.prev" ]; then keep_addons "$APP_DIR.prev" "$APP_DIR" || return 0; fi
    state_set ADDONS "$ver"
}

# 换上新程序的那一刻被打断（断电、强行关机）过的话，把旧程序放回原位再说
restore_app() {
    local d
    if [ ! -d "$NODE_DIR" ] && [ -x "$NODE_DIR.old/bin/node" ]; then mv "$NODE_DIR.old" "$NODE_DIR"; fi
    if [ -d "$APP_DIR" ]; then
        # 退回上一个版本时断在最后一步：换下来的那份还没改回「上一个版本」的名字
        if [ -d "$APP_DIR.rollback" ] && [ ! -d "$APP_DIR.prev" ]; then mv "$APP_DIR.rollback" "$APP_DIR.prev"; fi
        return 0
    fi
    for d in "$APP_DIR.broken" "$APP_DIR.rollback" "$APP_DIR.prev"; do
        if [ -f "$d/server.js" ]; then mv "$d" "$APP_DIR"; return; fi
    done
}

# 更新要同时放下新旧两份程序。提前说，比下载到一半失败好
need_space() {
    detect_free_mb
    [ -n "$FREE_MB" ] && [ "$FREE_MB" -lt 1000 ] || return 0
    die "硬盘空间不够，至少需要 1 GB，现在只剩 ${FREE_MB} MB。清出一些空间再来，酒馆和聊天记录都没有动。" \
        "Not enough disk space: need 1 GB, have ${FREE_MB} MB. Free some up and try again; nothing was changed."
}

# install_st [force]：装最新版酒馆；已经是最新版而且文件完整就跳过
install_st() {
    step "下载酒馆 SillyTavern" "Downloading SillyTavern"
    npm_env
    restore_app
    rescue_addons
    local meta ver url sri cur
    meta="$(st_latest_meta)" || die "查不到酒馆的最新版本，网络可能不稳定，请稍后重试。" \
        "Could not look up the latest SillyTavern version."
    read -r ver url sri <<EOF
$meta
EOF
    cur="$(st_version)"
    if [ "$cur" = "$ver" ] && app_healthy && [ "${1:-}" != force ]; then
        ok "已经是最新版 $ver" "Already on the latest version $ver"
        return 0
    fi
    [ -n "$cur" ] && info "当前版本 $cur → 最新版本 $ver" "Current $cur → latest $ver"
    need_space

    local tmp new="$APP_DIR.new"
    new_tmp; tmp="$TMP_NEW"
    if [ -n "${BACKUP_FIRST:-}" ]; then
        info "更新前先自动备份" "Backing up before updating"
        local f
        if f="$(do_backup auto)"; then ok "$f"; else warn "备份失败，继续更新（聊天记录不会被更新动到）" "Backup failed; continuing (updating does not touch your chats)"; fi
    fi
    info "下载酒馆 ${ver}（约 40 MB）" "Downloading SillyTavern $ver (~40 MB)"
    # 两个源的包是同一个文件，完整性校验值一样
    local got="" u
    for u in "$url" "$NPM_FALLBACK/sillytavern/-/sillytavern-$ver.tgz"; do
        fetch "$tmp/st.tgz" "$u" || continue
        if verify_integrity "$tmp/st.tgz" "$sri"; then got=1; break; fi
        got=bad
        warn "校验不通过，换一个下载源" "Checksum mismatch, trying another mirror"
    done
    [ "$got" = bad ] && die "酒馆安装包校验不通过（文件可能下坏了），请重试。" "SillyTavern package checksum mismatch."
    [ -n "$got" ] || die "酒馆下载失败，请检查网络后重试。" "SillyTavern download failed."

    rm -rf "$new"
    mkdir -p "$new"
    tar -xzf "$tmp/st.tgz" -C "$new" --strip-components 1 || die "酒馆解压失败。" "Failed to unpack SillyTavern."

    # npm 上的包不带 package-lock.json，去 GitHub 拿对应版本的锁文件，保证装的依赖和官方一致
    local lock_ok=0
    # shellcheck disable=SC2046
    if fetch_quiet "$tmp/package-lock.json" $(gh_urls SillyTavern/SillyTavern "$ver" package-lock.json); then
        if "$NODE" -e 'const l = require(process.argv[1]); process.exit(l.version === process.argv[2] ? 0 : 1)' \
                "$tmp/package-lock.json" "$ver" 2>/dev/null; then
            cp "$tmp/package-lock.json" "$new/package-lock.json"
            lock_ok=1
        fi
    fi

    step "安装酒馆需要的组件（1～3 分钟）" "Installing dependencies (1-3 minutes)"
    local npm_args="--omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error"
    local ok_npm=0
    for _ in 1 2; do
        if [ "$lock_ok" = 1 ]; then
            # shellcheck disable=SC2086
            (cd "$new" && NODE_ENV=production "$NPM" ci $npm_args) && { ok_npm=1; break; }
        else
            # shellcheck disable=SC2086
            (cd "$new" && NODE_ENV=production "$NPM" install --no-save $npm_args) && { ok_npm=1; break; }
        fi
        # 第一次失败就换另一个源再试
        warn "安装组件失败，换个源再试一次" "npm failed, retrying with the other registry"
        local swap="$NPM_REGISTRY"; NPM_REGISTRY="$NPM_FALLBACK"; NPM_FALLBACK="$swap"
        npm_env
    done
    [ "$ok_npm" = 1 ] || die "酒馆的组件没装上。" "Failed to install SillyTavern's dependencies."
    rm -rf "$EST_HOME/runtime/npm-cache" "$tmp"
    if [ -d "$APP_DIR" ]; then
        keep_addons "$APP_DIR" "$new" || die "你装的扩展复制不过去，硬盘可能满了。酒馆还是原来的版本，没有动。" \
            "Could not carry your extensions over; the disk may be full. SillyTavern was left as it was."
    fi

    # 换上新版本；旧版本留一份，新版本出问题时可以退回。
    # 重装同一个版本、修复坏掉的程序时，换下来的那份没有用，原来的「上一个版本」要留着
    local old="$APP_DIR.prev"
    if [ -z "$cur" ] || [ "$cur" = "$ver" ] || [ "${1:-}" = force ]; then old="$APP_DIR.broken"; fi
    # 上次没删干净的也清掉：只剩半份的 .broken 不能在断电后被当成好的放回来
    rm -rf "$old" "$APP_DIR.broken" "$APP_DIR.rollback"
    if [ -d "$APP_DIR" ]; then
        mv "$APP_DIR" "$old" || die "换不上新版本，酒馆还是原来的版本。" "Could not swap in the new version; SillyTavern was left as it was."
    fi
    if ! mv "$new" "$APP_DIR"; then
        [ -d "$old" ] && mv "$old" "$APP_DIR"
        die "换不上新版本，已经放回原来的版本。" "Could not swap in the new version; put the old one back."
    fi
    state_set ADDONS "$ver"
    rm -rf "$APP_DIR.broken"
    ok "酒馆 $ver 安装完成" "SillyTavern $ver installed"
}

# ------------------------------------------------------------- 配置 ---

# 酒馆默认的 DEBUG 级别会把发给 AI 的完整聊天内容写进运行记录，而诊断报告带着运行记录的末尾。
# INFO 也不行：AI Horde、NovelAI 的回复、语音转出来的文字、图片描述都是 INFO。所以改成 WARN。
# 启动时那几行（版本、网址）不受级别影响，照样看得到。
# 旧记录里可能有聊天内容，趁改配置时一起删掉。
# 启动时也要跑：旧工具箱自更新后，那一次更新走的还是旧代码
quiet_logs() {
    [ -f "$CONFIG" ] && grep -q '^  minLogLevel: [01]' "$CONFIG" || return 0
    sed 's/^  minLogLevel: [01]/  minLogLevel: 2/' "$CONFIG" > "$CONFIG.tmp" && mv "$CONFIG.tmp" "$CONFIG"
    rm -f "$LOG_DIR"/st-*.log
}

write_config() {
    mkdir -p "$DATA_DIR" "$LOG_DIR" "$BACKUP_DIR"
    if [ ! -f "$CONFIG" ]; then
        # 没装苹果开发者工具的 Mac 上一调用系统 git 就弹窗，没装 Git 的电脑也不少，
        # 统一用酒馆内置的 git 功能装扩展
        sed 's/^  backend: auto$/  backend: builtin/' "$APP_DIR/default/config.yaml" > "$CONFIG"
        ok "已生成配置文件" "Config created"
    fi
    quiet_logs

    # 没装开发者工具时，/usr/bin/git 只是个会弹窗的空壳，给酒馆一个直接返回失败的占位 git
    mkdir -p "$NOGIT_DIR"
    printf '#!/bin/sh\nexit 1\n' > "$NOGIT_DIR/git"
    chmod +x "$NOGIT_DIR/git"
    touch "$MARKER"
}

seed_tokenizers() {
    mkdir -p "$DATA_DIR/_cache"
    local name missing=""
    for name in $TOKENIZERS; do
        [ -s "$DATA_DIR/_cache/$name.json.gz" ] || missing="$missing $name"
    done
    [ -n "$missing" ] || return 0
    step "预先下载分词器（让字数统计更准）" "Pre-downloading tokenizers"
    for name in $missing; do
        # shellcheck disable=SC2046
        if fetch_quiet "$DATA_DIR/_cache/$name.json.gz" $(gh_urls SillyTavern/SillyTavern-Tokenizers main "$name.json.gz"); then
            ok "$name"
        else
            warn "$name 没下载到，不影响使用" "$name skipped (not required)"
        fi
    done
}

# ------------------------------------------------------ 导入旧数据 ---

# 找这台 Mac 上别的酒馆（官方安装、免安装包、STL 启动器……）的数据文件夹
find_old_data() {
    local d
    # 从 GitHub 下载的压缩包解开来叫 SillyTavern-release、SillyTavern-1.13.0，所以名字后面放宽
    {
        for d in "$HOME"/SillyTavern*/data "$HOME"/SillyTavern*/SillyTavern*/data; do
            [ -d "$d/default-user" ] && printf '%s\n' "$d"
        done
        find "$EST_DESKTOP" "$HOME/Downloads" "$HOME/Documents" -maxdepth 6 -type d \
            -path '*/SillyTavern*/data/default-user' 2>/dev/null | sed 's#/default-user$##'
    } | EST_SELF_DIR="$EST_HOME/" awk 'index($0, ENVIRON["EST_SELF_DIR"]) != 1 && !seen[$0]++'
}

# 把 src 里的东西合并复制到 dest，原文件不动
merge_copy() {
    if [ "$PLATFORM" = mac ]; then ditto "$1" "$2"; else cp -R "$1/." "$2/"; fi
}

# 这个数据文件夹里有多少聊天和角色，帮用户认出是哪一个
describe_data() {
    local chats chars
    chats="$(find "$1" -path '*/chats/*' -name '*.jsonl' 2>/dev/null | wc -l | tr -d ' ')"
    chars="$(find "$1"/*/characters -maxdepth 1 -name '*.png' 2>/dev/null | wc -l | tr -d ' ')"
    t "$chars 个角色、$chats 段聊天" "$chars characters, $chats chats"
}

# 导入会盖掉同名的文件，所以现在的数据没备份成功就不能往下走
import_data() {
    local src="$1" saved=""
    if [ -d "$DATA_DIR/default-user" ]; then
        info "先把现在的数据备份一下" "Backing up current data first"
        saved="$(do_backup before)" || die "现在的数据备份不了（硬盘可能满了），所以没有动它。清出一些空间再试。" \
            "Could not back up your current data (the disk may be full), so nothing was changed. Free up some space and try again."
    fi
    if ! { mkdir -p "$DATA_DIR" && merge_copy "$src" "$DATA_DIR"; }; then
        if [ -n "$saved" ]; then
            die "没有复制完，硬盘可能满了。导入之前的数据备份在 $saved" \
                "The copy did not finish; the disk may be full. Your data from before is in $saved"
        fi
        # 第一次安装时导入失败，不拦着安装：原来的文件还在，以后可以在工具箱里再导入
        warn "没有复制完，硬盘可能满了。原来的文件没动，清出空间后可以在工具箱里选 5 再导入一次。" \
            "The copy did not finish; the disk may be full. The originals are untouched; free up space and choose 5 in the toolbox to try again."
        return 1
    fi
    # 挨个试着恢复几份备份时，最早那份「恢复前」里才是今天的聊天，不能被后面的挤掉
    keep_newest before 3 14
    ok "已导入：${2:-$src}" "Imported: ${2:-$src}"
}

offer_import() {
    local list n src i=1 choice
    # 酒馆开着的时候导入，网页一保存设置就会把刚导入的盖掉
    st_running_port >/dev/null && die "请先关掉酒馆再导入。" "Close SillyTavern first."
    list="$(find_old_data)"
    [ -n "$list" ] || { [ "${1:-}" = menu ] && info "没有找到别的酒馆数据。" "No other SillyTavern data found."; return 0; }
    n="$(printf '%s\n' "$list" | wc -l | tr -d ' ')"
    step "发现${MACHINE}上已经有酒馆的聊天记录" "Found existing SillyTavern data on $MACHINE"
    printf '%s\n' "$list" | while IFS= read -r src; do
        printf '   %s) %s  %s(%s)%s\n' "$i" "${src/#$HOME/~}" "$C_D" "$(describe_data "$src")" "$C_0"
        i=$((i + 1))
    done
    info "导入是「复制」，原来的文件不会被改动。" "Importing copies the files; the originals stay untouched."
    if { [ "${EST_YES:-}" = 1 ] && [ -z "${EST_ANSWERS:-}" ]; } || ! has_input; then
        info "（非交互模式，跳过导入）" "(non-interactive, skipping import)"
        return 0
    fi
    printf '  %s ' "$(t "要导入哪一个？输入编号，直接回车跳过：" "Import which one? Enter a number, or press Enter to skip:")"
    read_reply
    choice="$REPLY_TEXT"
    case "$choice" in
        ''|*[!0-9]*) info "跳过导入" "Skipped"; return 0 ;;
    esac
    [ "$choice" -ge 1 ] && [ "$choice" -le "$n" ] || { info "跳过导入" "Skipped"; return 0; }
    import_data "$(printf '%s\n' "$list" | sed -n "${choice}p")"
}

# --------------------------------------------------------- 快捷方式 ---

install_self() {
    mkdir -p "$EST_HOME"
    # 不能用 $0：bash -c 运行时 $0 是 /bin/bash 本身
    local me="${BASH_SOURCE[0]:-}"
    rm -f "$SELF.new"
    # 下载缓存可能给一份旧的安装脚本，旧的不能盖掉新的工具箱
    local have
    have="$(sed -n 's/^EST_VERSION="\(.*\)"$/\1/p' "$SELF" 2>/dev/null | head -n 1)"
    if [ -n "$have" ] && version_gt "$have" "$EST_VERSION" && "$BASH_BIN" -n "$SELF" 2>/dev/null; then return 0; fi
    if [ -n "$me" ] && [ -f "$me" ]; then
        [ "$(cd "$(dirname "$me")" && pwd)/$(basename "$me")" = "$SELF" ] && return 0
        cp "$me" "$SELF.new"
    elif [ -n "${BASH_EXECUTION_STRING:-}" ]; then
        # 通过 bash -c "$(curl …)" 运行时，脚本内容就在这个变量里
        printf '%s\n' "$BASH_EXECUTION_STRING" > "$SELF.new"
    fi
    if [ -f "$SELF.new" ] && grep -q '^EST_VERSION=' "$SELF.new" && "$BASH_BIN" -n "$SELF.new" 2>/dev/null; then
        mv "$SELF.new" "$SELF"
    else
        rm -f "$SELF.new"
    fi
    chmod +x "$SELF" 2>/dev/null
}

# write_launchers 文件夹：在这个文件夹里放「启动」和「工具箱」两个可以双击的文件
write_launchers() {
    local start tools
    start="$1/$(t "酒馆 SillyTavern" "SillyTavern").command"
    tools="$1/$(t "酒馆工具箱" "SillyTavern Toolbox").command"
    { printf '#!%s\n# Easy SillyTavern：启动酒馆\nexec "%s" "%s" start\n' "$BASH_BIN" "$BASH_BIN" "$SELF" > "$start" &&
      printf '#!%s\n# Easy SillyTavern：更新、备份、诊断、卸载\nexec "%s" "%s" menu\n' "$BASH_BIN" "$BASH_BIN" "$SELF" > "$tools" &&
      chmod +x "$start" "$tools"; } 2>/dev/null || return 1
    LAUNCHERS="$start|$tools"
}

# write_commands 文件夹：放 tavern 和 tavern-tools 两个命令
write_commands() {
    mkdir -p "$1" 2>/dev/null || return 1
    { printf '#!%s\nexec "%s" "%s" start\n' "$BASH_BIN" "$BASH_BIN" "$SELF" > "$1/tavern" &&
      printf '#!%s\nexec "%s" "%s" menu\n' "$BASH_BIN" "$BASH_BIN" "$SELF" > "$1/tavern-tools" &&
      chmod +x "$1/tavern" "$1/tavern-tools"; } 2>/dev/null
}

# desktop_entry 名字 命令：打印一个 .desktop 文件
desktop_entry() {
    cat <<EOF
[Desktop Entry]
Type=Application
Name=$1
Exec=$BASH_BIN "$SELF" $2
Path=$EST_HOME
Icon=$EST_HOME/icon.png
Terminal=true
Categories=Network;Chat;
EOF
}

make_shortcuts_linux() {
    local dir bin="$HOME/.local/bin" apps="$HOME/.local/share/applications" made="" f
    write_commands "$bin" && made="$bin/tavern|$bin/tavern-tools"
    cp "$APP_DIR/public/img/apple-icon-144x144.png" "$EST_HOME/icon.png" 2>/dev/null
    for dir in "$apps" "$EST_DESKTOP"; do
        [ "$dir" = "$apps" ] && mkdir -p "$dir" 2>/dev/null
        [ -d "$dir" ] || continue
        desktop_entry "$(t "酒馆 SillyTavern" "SillyTavern")" start > "$dir/easy-sillytavern.desktop" 2>/dev/null || continue
        desktop_entry "$(t "酒馆工具箱" "SillyTavern Toolbox")" menu > "$dir/easy-sillytavern-tools.desktop" 2>/dev/null || continue
        for f in "$dir/easy-sillytavern.desktop" "$dir/easy-sillytavern-tools.desktop"; do
            chmod +x "$f"
            # GNOME 的桌面图标不信任就双击不了
            gio set "$f" metadata::trusted true >/dev/null 2>&1
            made="$made|$f"
        done
    done
    state_set SHORTCUTS "${made#|}"
    ok "应用菜单里放好了「$(t "酒馆 SillyTavern" "SillyTavern")」和「$(t "酒馆工具箱" "SillyTavern Toolbox")」" \
        "Added SillyTavern and its toolbox to your applications menu"
}

make_shortcuts_termux() {
    write_commands "$NODE_DIR/bin" || return 0
    state_set SHORTCUTS "$NODE_DIR/bin/tavern|$NODE_DIR/bin/tavern-tools"
    ok "命令放好了：tavern 启动酒馆，tavern-tools 打开工具箱" "Commands ready: tavern starts it, tavern-tools opens the toolbox"
}

SHORTCUT_FAILED=""
make_shortcuts() {
    [ "${EST_NO_SHORTCUTS:-}" = 1 ] && return 0
    case "$PLATFORM" in
        linux) make_shortcuts_linux; return ;;
        termux) make_shortcuts_termux; return ;;
    esac
    # 安装文件夹里总放一份，桌面上的被删了或者没放成，也能从这里找到
    write_launchers "$EST_HOME"
    # 第一次往桌面写文件时 macOS 会问「终端想访问桌面文件夹」，点了「不允许」就会失败
    if [ -d "$EST_DESKTOP" ] && write_launchers "$EST_DESKTOP"; then
        state_set SHORTCUTS "$LAUNCHERS"
        ok "桌面上放好了「$(t "酒馆 SillyTavern" "SillyTavern")」和「$(t "酒馆工具箱" "SillyTavern Toolbox")」" \
            "Shortcuts created on the Desktop"
    else
        SHORTCUT_FAILED=1
        warn "没能在桌面放图标（可能点了「不允许」）。以后打开「访达」，按 ⌘⇧H，进「SillyTavern-Easy」文件夹，双击里面的「酒馆 SillyTavern」" \
            "Could not put shortcuts on the Desktop. Open Finder, press Cmd+Shift+H, go into SillyTavern-Easy and double-click \"SillyTavern\"."
        open "$EST_HOME" 2>/dev/null
    fi
}

# ------------------------------------------------------------- 启动 ---

# 这个进程的命令行
proc_cmdline() {
    if [ "$PLATFORM" = mac ]; then
        ps -p "$1" -o command= 2>/dev/null
    else
        { tr '\0' ' ' < "/proc/$1/cmdline"; } 2>/dev/null
    fi
}

# 打印正在运行的「这一份」酒馆的端口。启动时把进程号和端口记在 run.info 里，退出时删掉；
# 窗口被强行关掉时文件还在，所以要看这个进程号现在还是不是酒馆（重启后可能被别的程序用了）。
# 不靠 lsof 扫端口：手机和不少 Linux 上没有 lsof，安卓也不让看别的进程的端口
st_running_port() {
    local pid port
    [ -f "$RUN_INFO" ] || return 1
    read -r pid port < "$RUN_INFO" || return 1
    [ -n "$pid" ] && [ -n "$port" ] || return 1
    case "$(proc_cmdline "$pid")" in
        *server.js*) printf '%s' "$port" ;;
        *) return 1 ;;
    esac
}

# 连得上就是有程序在听。bash 自带，不依赖 lsof
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

open_url() {
    case "$PLATFORM" in
        mac) open "$1" ;;
        *) xdg-open "$1" >/dev/null 2>&1 & ;;
    esac
}

# 打开文件夹或文件。打不开也没关系，路径已经显示在屏幕上了；手机上就不打开了
show_path() {
    case "$PLATFORM" in
        mac) open "$@" 2>/dev/null ;;
        linux) case "$1" in
                   -R) xdg-open "$(dirname "$2")" >/dev/null 2>&1 & ;;
                   -e) xdg-open "$2" >/dev/null 2>&1 & ;;
                   *) xdg-open "$1" >/dev/null 2>&1 & ;;
               esac ;;
    esac
}

free_port() {
    local p pref
    pref="$(state_get PORT)"
    if [ -n "$pref" ] && ! port_busy "$pref"; then printf '%s' "$pref"; return 0; fi
    for p in $(seq "$PORT_FIRST" "$PORT_LAST"); do
        port_busy "$p" || { printf '%s' "$p"; return 0; }
    done
    return 1
}

cmd_start() {
    printf '\033]0;%s\007' "$(t "酒馆 SillyTavern（用的时候别关这个窗口）" "SillyTavern (keep this window open)")"
    if lock_owner >/dev/null; then
        die "另一个窗口正在安装或更新，等它跑完再启动。" "Another window is installing or updating. Start SillyTavern once it finishes."
    fi
    restore_app
    is_installed || die "酒馆还没装好，请重新运行安装命令。" "SillyTavern is not installed yet."

    local port
    if port="$(st_running_port)"; then
        ok "酒馆已经在运行，已在浏览器里打开。这个窗口可以关掉。" \
            "SillyTavern is already running; opened it in your browser."
        [ "${EST_NO_BROWSER:-}" = 1 ] || open_url "http://127.0.0.1:$port/"
        exit 0
    fi
    port="$(free_port)" || die "端口 ${PORT_FIRST}～$PORT_LAST 都被占用了，重启电脑后再试。" \
        "Ports $PORT_FIRST-$PORT_LAST are all busy. Restart your device and try again."
    [ "$port" != "$PORT_FIRST" ] && warn "$PORT_FIRST 端口被别的程序占了，这次用 $port" \
        "Port $PORT_FIRST is busy, using $port"
    quiet_logs
    rescue_addons

    # 多出来的启动参数放在 $@ 里：bash 3.2 的空数组在 set -u 下会报错
    set --
    detect_proxy
    if [ -n "$PROXY_URL" ]; then
        # 让酒馆连 OpenAI、Claude、Gemini 这些接口时也走代理
        set -- --requestProxyEnabled=true "--requestProxyUrl=$PROXY_URL"
    fi
    [ "${EST_NO_BROWSER:-}" = 1 ] && set -- "$@" --browserLaunchEnabled=false
    [ "$HAS_CLT" = 1 ] || export PATH="$NOGIT_DIR:$PATH"
    export PATH="$NODE_DIR/bin:$PATH"

    local keep_hint stop_hint
    case "$PLATFORM" in
        mac) keep_hint="$(t "用的时候【不要关掉】这个窗口" "Keep this window open while you use it")"
             stop_hint="$(t "用完直接关掉这个窗口（问你时点「终止」）" "Close this window when you are done")" ;;
        linux) keep_hint="$(t "用的时候【不要关掉】这个窗口" "Keep this window open while you use it")"
               stop_hint="$(t "用完按 Ctrl+C，或者直接关掉这个窗口" "Press Ctrl+C or close this window when you are done")" ;;
        termux) keep_hint="$(t "用的时候别把 Termux 从后台划掉，通知栏的 Termux 通知也别关" "Do not swipe Termux away while you use it")"
                stop_hint="$(t "用完回到 Termux，按屏幕下方的 CTRL，再按 C" "Back in Termux, tap CTRL then C when you are done")"
                termux-wake-lock 2>/dev/null ;;
    esac

    clear 2>/dev/null
    cat <<EOF

  ================================================
$(t "      酒馆 SillyTavern $(st_version) 正在启动……" "      Starting SillyTavern $(st_version)...")

$(t "   · 启动好后浏览器会自动打开" "   · Your browser will open by itself")
   · $keep_hint
   · $stop_hint
$(t "   · 浏览器没打开的话，手动访问 http://127.0.0.1:$port" "   · If the browser does not open: http://127.0.0.1:$port")
EOF
    [ -n "$PROXY_URL" ] && printf '%s\n' "$(t "   · 已自动使用代理 $(safe_url "$PROXY_URL")" "   · Using proxy $(safe_url "$PROXY_URL")")"
    cat <<EOF
  ================================================
$(t "   （下面滚动的英文是运行记录，不用管）" "   (The log below is for troubleshooting.)")

EOF

    mkdir -p "$LOG_DIR"
    ls -1t "$LOG_DIR"/st-*.log 2>/dev/null | tail -n +6 | while IFS= read -r f; do rm -f "$f"; done
    local log
    log="$LOG_DIR/st-$(date +%Y%m%d-%H%M%S).log"

    cd "$APP_DIR" || die "找不到酒馆程序文件夹。" "SillyTavern folder missing."
    # 用 sh 先记下自己的进程号再 exec 成 node：st_running_port 靠它认出这一份酒馆
    # shellcheck disable=SC2016
    NODE_ENV=production sh -c 'echo "$$ $1" > "$2"; shift 2; exec "$@"' sh "$port" "$RUN_INFO" \
        "$NODE" server.js --configPath "$CONFIG" --dataRoot "$DATA_DIR" --port "$port" "$@" 2>&1 | redact | tee -a "$log"
    local code="${PIPESTATUS[0]}"
    rm -f "$RUN_INFO"
    [ "$PLATFORM" = termux ] && termux-wake-unlock 2>/dev/null

    echo ""
    # 酒馆启动失败时自己会说 critical error，但退出码还是 0，所以两样都要看
    if grep -q 'A critical error has occurred' "$log" 2>/dev/null; then
        [ "$code" -ne 0 ] || code=1
    fi
    if [ "$code" -ne 0 ] && [ "$code" -ne 130 ] && [ "$code" -ne 143 ]; then
        err "酒馆意外退出了（错误码 ${code}）。" "SillyTavern exited unexpectedly (code $code)."
        info "运行记录：$log" "Log: $log"
        offer_repair "$log"
        info "可以打开「酒馆工具箱」选「诊断」生成报告。" "Run diagnose from the toolbox for a report."
    else
        ok "酒馆已关闭。" "SillyTavern stopped."
    fi
    pause
    exit "$code"
}

# 酒馆因为程序文件缺了、坏了而起不来时，问一句就重新下载一份。聊天记录在 data 里，不会动
offer_repair() {
    grep -qE 'Cannot find (module|package)|MODULE_NOT_FOUND|SyntaxError' "$1" 2>/dev/null || return 0
    has_input || return 0
    warn "看起来酒馆的程序文件不完整。" "SillyTavern's program files look incomplete."
    ask "现在重新下载修复吗？（聊天记录不会动）" "Download a fresh copy now? (Your chats are not touched.)" y || return 0
    cmd_repair
    ok "修好了，再启动一次试试。" "Repaired. Try starting it again."
}

cmd_repair() {
    st_running_port >/dev/null && die "请先关掉酒馆再修复。" "Close SillyTavern first."
    detect_system
    lock
    choose_sources
    install_node
    install_st force
    write_config
    unlock
}

# ------------------------------------------------------------- 备份 ---

# do_backup [类型]：把 data 和 config.yaml 打包到 backups/，打印文件路径。
# auto 是更新前的，只留最近 5 份；before 是恢复、导入之前的，单独算，
# 不然挨个试着恢复时，会把正要恢复的那份旧备份挤掉
do_backup() {
    [ -d "$DATA_DIR" ] || return 1
    mkdir -p "$BACKUP_DIR"
    local kind="${1:-manual}" f
    f="$BACKUP_DIR/$kind-$(date +%Y%m%d-%H%M%S).tar.gz"
    # 缓存类的文件夹不备份，能自己重新生成。
    # umask：里面有 API 密钥，这台电脑上的别的用户不该读得到。
    # COPYFILE_DISABLE：Mac 的 tar 会给文件配一个「._名字」装附加信息，拿到别的系统上恢复会多出一堆打不开的角色卡
    local rc=0
    (umask 077; COPYFILE_DISABLE=1 tar -czf "$f.part" -C "$EST_HOME" \
        --exclude 'data/_cache' --exclude 'data/_webpack' --exclude 'data/_uploads' data config.yaml 2>/dev/null) || rc=$?
    # Linux 和 Termux 的 tar 用 1 表示「打包时有文件正在变」，酒馆开着时备份很常见，包是好的
    if [ "$rc" -ne 0 ] && ! { [ "$rc" -eq 1 ] && [ "$PLATFORM" != mac ] && [ -s "$f.part" ]; }; then
        rm -f "$f.part"
        return 1
    fi
    # 做完了才改成正式的名字：备份到一半窗口被关掉，不会留下一个看着正常、其实不全的备份
    mv "$f.part" "$f" || return 1
    keep_newest auto 5
    printf '%s' "$f"
}

# keep_newest 类型 几份 [天数]：给了天数的话，比这更新的一份都不删
keep_newest() {
    ls -1t "$BACKUP_DIR/$1"-*.tar.gz 2>/dev/null | tail -n +"$(($2 + 1))" | while IFS= read -r old; do
        [ -z "${3:-}" ] || [ -n "$(find "$old" -mtime +"$3" 2>/dev/null)" ] || continue
        rm -f "$old"
    done
}

cmd_backup() {
    step "备份聊天记录和设置" "Backing up your data"
    local f
    lock
    f="$(do_backup manual)" || die "备份失败，硬盘可能满了。清出一些空间再试。" "Backup failed; the disk may be full. Free up some space and try again."
    unlock
    ok "备份好了：${f}（$(du -h "$f" | awk '{print $1}')）" "Backup saved: $f"
    warn "备份里有你的聊天记录和 API 密钥，只拷给自己，别发给别人。" \
        "This backup contains your chats and API keys. Keep it to yourself."
    show_path -R "$f"
    # 手机的文件管理器看不到 Termux 里面，要拷到「下载」才拿得出来
    if [ "$PLATFORM" = termux ]; then
        if [ -d "$HOME/storage/downloads" ]; then
            cp "$f" "$HOME/storage/downloads/" && ok "手机的「下载」文件夹里也放了一份" "Also copied to your phone's Downloads folder"
        else
            info "想把备份拿到 Termux 外面：先运行 termux-setup-storage 并允许，再备份一次，就会放进手机的「下载」文件夹。" \
                "To get backups out of Termux, run termux-setup-storage, allow it, and back up again."
        fi
    fi
}

# 解开备份用的 zip（Windows 版做的备份是 zip）
unzip_to() {
    if [ "$PLATFORM" = mac ]; then
        ditto -x -k "$1" "$2" 2>/dev/null
    elif command -v unzip >/dev/null 2>&1; then
        # 返回 1 只是有提醒，文件都解出来了
        unzip -q "$1" -d "$2" 2>/dev/null || [ $? -eq 1 ]
    elif command -v python3 >/dev/null 2>&1; then
        python3 -m zipfile -e "$1" "$2" 2>/dev/null
    else
        return 1
    fi
}

cmd_restore() {
    st_running_port >/dev/null && die "请先关掉酒馆再恢复。" "Close SillyTavern first."
    local list n i=1 choice f tmp d p ext cands=""
    # 自己的 backups 里全部都算；桌面和下载文件夹（隔空投送、微信存的文件常在这里）只认备份的文件名，
    # 用户文件夹是卸载时桌面放不了备份的退路。
    # Windows 版做的 .zip 也认，换电脑时拷过来就能恢复
    for ext in tar.gz zip; do
        cands="$cands
$BACKUP_DIR/*.$ext"
        for d in "$EST_DESKTOP" "$HOME/Downloads" "$HOME"; do
            for p in 酒馆数据备份 SillyTavern-backup manual auto before final; do
                cands="$cands
$d/$p-*.$ext"
            done
        done
    done
    # shellcheck disable=SC2086
    # 先挑出真的存在的文件再按时间排：把不存在的名字也交给 ls 的话，有的系统就不按时间排了。
    # /dev/null 垫底：一个备份都没有时，Linux 的 xargs 也会运行 ls，没有它就会把当前文件夹列出来
    list="$(IFS=$'\n'; for f in $cands; do [ -f "$f" ] && printf '%s\0' "$f"; done | xargs -0 ls -1t /dev/null 2>/dev/null | grep -v '^/dev/null$' | awk '!seen[$0]++')"
    [ -n "$list" ] || { info "还没有备份。" "No backups yet."; return 0; }
    n="$(printf '%s\n' "$list" | wc -l | tr -d ' ')"
    step "选一个备份恢复（越靠上越新）" "Pick a backup to restore (newest first)"
    printf '%s\n' "$list" | while IFS= read -r f; do
        printf '   %s) %s  %s(%s)%s\n' "$i" "$(basename "$f")" "$C_D" "$(du -h "$f" | awk '{print $1}')" "$C_0"
        i=$((i + 1))
    done
    has_input || return 0
    printf '  %s ' "$(t "输入编号，直接回车取消：" "Enter a number, or press Enter to cancel:")"
    read_reply
    choice="$REPLY_TEXT"
    case "$choice" in ''|*[!0-9]*) return 0 ;; esac
    [ "$choice" -ge 1 ] && [ "$choice" -le "$n" ] || return 0
    f="$(printf '%s\n' "$list" | sed -n "${choice}p")"
    lock
    # 解在安装文件夹里，不用系统的临时文件夹：有的 Linux 上那是内存，放不下几个 GB 的聊天记录
    tmp="$EST_HOME/.restore"
    rm -rf "$tmp"
    (umask 077; mkdir -p "$tmp") || die "建不了临时文件夹，硬盘可能满了。" "Could not create a temporary folder; the disk may be full."
    # 传到一半断掉的备份也能解出前面一部分，所以要看解压有没有报错，不能只看文件夹在不在
    local rc=0
    case "$f" in
        *.zip) unzip_to "$f" "$tmp" || rc=1 ;;
        *)     tar -xzf "$f" -C "$tmp" data 2>/dev/null || rc=1 ;;
    esac
    if [ "$rc" -ne 0 ] || [ ! -d "$tmp/data" ]; then
        rm -rf "$tmp"
        die "这个备份打不开或者不完整（可能没传完），也可能是硬盘满了。现在的数据没有动。重新拷一次再试。" \
            "This backup cannot be read or is incomplete (a cut-off copy?), or the disk is full. Your current data was not touched. Copy it over again and retry."
    fi
    # 0.4.0 以前在 Mac 上做的备份里夹着「._名字」的附加信息文件，不是真的角色卡和聊天
    find "$tmp/data" -name '._*' -type f -exec rm -f {} + 2>/dev/null
    # 恢复前 import_data 会先把现在的数据再备份一份，恢复错了还能回来
    import_data "$tmp/data" "$(basename "$f")"
    rm -rf "$tmp"
    unlock
}

# ------------------------------------------------------------- 更新 ---

# a 比 b 新就成功。只往新版本走：jsDelivr 发版后几个小时内还可能给旧文件
version_gt() {
    awk -v a="$1" -v b="$2" 'BEGIN {
        split(a, x, "."); split(b, y, ".")
        for (i = 1; i <= 3; i++) { if (x[i] + 0 > y[i] + 0) exit 0; if (x[i] + 0 < y[i] + 0) exit 1 }
        exit 1
    }'
}

self_update() {
    local new="$SELF.new" new_ver
    # shellcheck disable=SC2046
    if fetch_quiet "$new" $(gh_urls "$EST_REPO" "$EST_BRANCH" mac/easy-st.sh); then
        new_ver="$(sed -n 's/^EST_VERSION="\(.*\)"$/\1/p' "$new" | head -n 1)"
        # 先检查语法和结尾，下坏了、没下完或者被网页替换了都不会覆盖
        if [ -n "$new_ver" ] && version_gt "$new_ver" "$EST_VERSION" && grep -q '^main "\$@"$' "$new" && "$BASH_BIN" -n "$new" 2>/dev/null; then
            # 用 mv 换成新文件，不能直接覆盖：bash 是边读边跑的，脚本被改写后会读到错位的内容。
            # 新文件就放在旁边，这样 mv 只是改名，断电也不会留下半个工具箱
            chmod +x "$new" && mv "$new" "$SELF" &&
                ok "工具箱已更新到 ${new_ver}。关掉工具箱再打开，才能看到新功能。" "Toolbox updated to $new_ver. Close the toolbox and open it again to see what is new."
        fi
    fi
    rm -f "$new"
}

# 同一时间只让一个安装 / 更新动程序文件：命令粘贴了两次、开了两个工具箱都更新，会互相踩坏。
# 锁是一个文件夹，里面记着进程号；那个进程不在了就是上次被强行关掉留下的，可以接手
lock_owner() {
    local pid
    pid="$(cat "$EST_HOME/.lock/pid" 2>/dev/null)"
    [ -n "$pid" ] && [ "$pid" != "$$" ] && kill -0 "$pid" 2>/dev/null || return 1
    # 进程号会被重复使用：断电重启后，锁里的号码可能已经是别的程序的了。安装器都是用 bash 跑的
    case "$(proc_cmdline "$pid")" in *bash*) printf '%s' "$pid" ;; *) return 1 ;; esac
}

lock() {
    local dir="$EST_HOME/.lock"
    [ -n "$LOCK_HELD" ] && return 0
    mkdir -p "$EST_HOME"
    if ! mkdir "$dir" 2>/dev/null && lock_owner >/dev/null; then
        err "另一个窗口正在安装或更新，等它跑完就行，这个窗口可以关掉。" \
            "Another window is already installing or updating. Let it finish; you can close this one."
        pause
        DIAG_SHOWN=1
        exit 1
    fi
    echo "$$" > "$dir/pid"
    LOCK_HELD=1
    # 上次装到一半、备份到一半被强行关掉的话，半成品能占好几百 MB
    clean_leftovers
}

# 半成品只有自己拿着锁的时候才能删，别的窗口可能正在用
clean_leftovers() {
    rm -rf "$APP_DIR.new" "$NODE_DIR.new" "$EST_HOME/.restore" "$SELF.new"
    rm -f "$BACKUP_DIR"/*.part
}

unlock() {
    [ "$(cat "$EST_HOME/.lock/pid" 2>/dev/null)" = "$$" ] && rm -rf "$EST_HOME/.lock"
    LOCK_HELD=""
}

# 退出时：放掉安装锁；手机上如果是意外退出（脚本自己出错，没走 die），也补打一段诊断信息
LOCK_HELD=""
on_exit() {
    local rc=$?
    [ -n "$LOCK_HELD" ] && { clean_leftovers; unlock; }
    [ -n "$WORK_TMP" ] && rm -rf "$WORK_TMP"
    case "$rc" in 0|2|130) return 0 ;; esac
    if [ "$PLATFORM" = termux ] && [ -z "$DIAG_SHOWN" ]; then termux_diag_block; fi
    return 0
}

cmd_update() {
    is_installed || die "酒馆还没装好，请重新运行安装命令。" "SillyTavern is not installed yet."
    if st_running_port >/dev/null; then
        die "酒馆正在运行。请先关掉酒馆的黑色窗口，再来更新。" "SillyTavern is running. Close it first."
    fi
    detect_system
    lock
    choose_sources
    # 粘贴安装命令进来的，跑的是刚下载的新脚本，装好的那份可能还是旧的
    install_self
    self_update
    install_node
    # 真的有新版本要换才备份：不然多点几次「检查更新」，5 份自动备份就全变成今天的了
    BACKUP_FIRST=1
    install_st
    BACKUP_FIRST=""
    write_config
    seed_tokenizers
    bundle_cardsmith
    make_shortcuts
    state_set SETUP "done"
    unlock
    ok "更新完成" "Update finished"
}

cmd_rollback() {
    [ -d "$APP_DIR.prev" ] || die "没有可以退回的旧版本。" "No previous version to roll back to."
    st_running_port >/dev/null && die "请先关掉酒馆再退回。" "Close SillyTavern first."
    local cur prev
    cur="$(st_version)"
    prev="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$APP_DIR.prev/package.json" | head -n 1)"
    ask "从 $cur 退回到 ${prev}？" "Roll back from $cur to $prev?" y || return 0
    lock
    # 更新以后新装的扩展也带过去
    keep_addons "$APP_DIR" "$APP_DIR.prev" || die "你装的扩展复制不过去，硬盘可能满了。版本没有变。" \
        "Could not carry your extensions over; the disk may be full. The version was not changed."
    rm -rf "$APP_DIR.rollback"
    mv "$APP_DIR" "$APP_DIR.rollback" || die "退回失败，版本没有变。" "Could not roll back; the version was not changed."
    if ! mv "$APP_DIR.prev" "$APP_DIR"; then
        mv "$APP_DIR.rollback" "$APP_DIR"
        die "退回失败，版本没有变。" "Could not roll back; the version was not changed."
    fi
    mv "$APP_DIR.rollback" "$APP_DIR.prev"
    state_set ADDONS "$prev"
    unlock
    ok "已退回到 $prev" "Rolled back to $prev"
}

# ------------------------------------------------------------- 诊断 ---

# 打印第一个真的写得进去的文件夹。macOS 上点过「不允许」的桌面，看起来存在，写的时候才失败
writable_dir() {
    local d
    for d in "$@"; do
        [ -d "$d" ] || continue
        if { : > "$d/.est-write-test"; } 2>/dev/null; then
            rm -f "$d/.est-write-test"
            printf '%s' "$d"
            return 0
        fi
    done
    return 1
}

cmd_doctor() {
    detect_system
    local report dir
    dir="$(writable_dir "$EST_DESKTOP" "$EST_HOME" "$HOME")" || die "找不到能写报告的文件夹。" "No writable folder for the report."
    report="$dir/$(t "酒馆诊断报告" "SillyTavern-diagnostics")-$(date +%Y%m%d-%H%M%S).txt"
    step "正在检查……" "Checking..."
    {
        echo "Easy SillyTavern $EST_VERSION diagnostics  $(date '+%Y-%m-%d %H:%M:%S')"
        echo "$SYS_DESC  platform=$PLATFORM  arch=$ARCH  rosetta=$ROSETTA  clt=$HAS_CLT  free=${FREE_MB:-?}MB  df=${DF_BIN:-none}  lang=$EST_LANG"
        echo "home=${EST_HOME/#$HOME/~}  installed=$(is_installed && echo yes || echo no)"
        echo "node=$([ -x "$NODE" ] && "$NODE" -v || echo none)  want_major=$NODE_MAJOR"
        echo "sillytavern=$(st_version)  prev=$([ -d "$APP_DIR.prev" ] && echo yes || echo no)"
        echo "state: $(tr '\n' ' ' < "$STATE" 2>/dev/null | sed "s#$HOME#~#g")"
        detect_proxy
        echo "proxy=$(safe_url "${PROXY_URL:-none}") src=${PROXY_SRC:-} dead=$(safe_url "${PROXY_DEAD:-}")"
        echo "running_port=$(st_running_port || echo none)"
        local p
        for p in 8000 8001 8002; do
            echo "port $p: $(lsof -nP -iTCP:$p -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1" pid="$2}')"
        done
        echo "--- network (http_code seconds)"
        apply_proxy
        local u
        for u in https://registry.npmjs.org/sillytavern/latest https://registry.npmmirror.com/sillytavern/latest \
                 https://nodejs.org/dist/index.json https://cdn.npmmirror.com/binaries/node/index.json \
                 https://raw.githubusercontent.com/SillyTavern/SillyTavern/release/package.json \
                 https://fastly.jsdelivr.net/gh/SillyTavern/SillyTavern@release/package.json \
                 https://api.openai.com https://api.anthropic.com https://generativelanguage.googleapis.com \
                 https://api.deepseek.com; do
            echo "$u $(curl -s -o /dev/null -r 0-0 --connect-timeout 5 --max-time 8 -w '%{http_code} %{time_total}' "$u" 2>/dev/null)"
        done
        echo "--- config (non-default keys)"
        if [ -f "$CONFIG" ] && [ -f "$APP_DIR/default/config.yaml" ]; then
            diff "$APP_DIR/default/config.yaml" "$CONFIG" | grep '^>' | grep -viE 'pass|token|secret|key|username' | head -n 30
        fi
        echo "--- last log"
        local last
        last="$(ls -1t "$LOG_DIR"/st-*.log 2>/dev/null | head -n 1)"
        [ -n "$last" ] && tail -n 80 "$last" | scrub_log | sed "s#$HOME#~#g"
    } 2>&1 | redact > "$report"
    # 文件夹能写，硬盘满了照样写不进去
    [ -s "$report" ] || { rm -f "$report"; die "报告没写成，硬盘可能满了。" "Could not write the report; the disk may be full."; }
    ok "报告在：$report" "Report saved: $report"
    info "密钥、代理密码和聊天内容都已经去掉了，可以发给帮你的人。发之前也可以自己打开看一眼。" \
        "API keys, proxy passwords and chats have been taken out, so you can share it. Feel free to read it first."
    show_path -e "$report"
}

# ------------------------------------------------------------- 卸载 ---

cmd_uninstall() {
    [ -f "$MARKER" ] && safe_home || die "$EST_HOME 不是 Easy SillyTavern 的安装目录，不敢删。" \
        "$EST_HOME does not look like an Easy SillyTavern install; refusing to delete it."
    st_running_port >/dev/null && die "请先关掉酒馆再卸载。" "Close SillyTavern first."
    step "卸载酒馆" "Uninstall"
    local keep=""
    if [ -d "$DATA_DIR/default-user" ] && ask "先把聊天记录和角色卡备份到桌面吗？（强烈建议）" \
            "Save your chats and characters to the Desktop first? (recommended)" y; then
        keep="$(do_backup final)" && tar -tzf "$keep" >/dev/null 2>&1 \
            || die "备份失败，没有卸载。" "Backup failed; nothing was removed."
        # 备份绝不能留在马上要删的文件夹里。桌面放不了（比如点过「不允许」）就放用户文件夹
        local dir dest
        dir="$(writable_dir "$EST_DESKTOP" "$HOME")" || die "备份没地方放（还在 ${keep}），没有卸载。" \
            "Nowhere to put the backup (still at $keep); nothing was removed."
        dest="$dir/$(t "酒馆数据备份" "SillyTavern-backup")-$(date +%Y%m%d-%H%M%S).tar.gz"
        mv "$keep" "$dest" || die "备份挪不出来（还在 ${keep}），没有卸载。" \
            "Could not move the backup (still at $keep); nothing was removed."
        keep="$dest"
        ok "备份在：$keep" "Backup: $keep"
    fi
    local f olds
    olds="$(find "$BACKUP_DIR" -name '*.tar.gz' 2>/dev/null | wc -l | tr -d ' ')"
    [ "$olds" -gt 0 ] && warn "以前做的 $olds 份备份也在这个文件夹里，会一起删掉。想留着就先回答 n，去 $BACKUP_DIR 拷出来。" \
        "This folder also holds $olds earlier backups, which will be deleted too. To keep them, answer n and copy them from $BACKUP_DIR first."
    ask "确定删除 $EST_HOME 吗？" "Delete $EST_HOME?" n || { info "已取消" "Cancelled"; return 0; }
    lock
    # SHORTCUTS 是用 | 隔开的一串路径
    state_get SHORTCUTS | tr '|' '\n' | while IFS= read -r f; do
        [ -n "$f" ] && rm -f "$f"
    done
    cd "$HOME" || true
    LOCK_HELD=""
    rm -rf "$EST_HOME"
    # 标记放回去：不然以后重装时，会以为这是别人的文件夹，不肯装
    [ ! -d "$EST_HOME" ] || : > "$MARKER"
    [ ! -d "$EST_HOME" ] || die "有些文件删不掉，请手动删除 $EST_HOME" "Some files could not be deleted; please remove $EST_HOME yourself."
    ok "已卸载。" "Uninstalled."
    exit 0
}

# ------------------------------------------------------ 写卡助手 ---

# Cardsmith：写角色卡、试玩体检的扩展。按仓库里 files.txt 的清单逐个下载，走和工具箱自更新一样的镜像，
# 国内不用翻墙。装在 default-user 的扩展文件夹里，文件夹名和酒馆自己「Install extension」装的一样
CARDSMITH_REPO="Horace-Maxwell/SillyTavern-Cardsmith"
# 下载并装好。失败时返回 1，原因放在 CS_ZH / CS_EN 里，由调用的地方决定要不要停下来
CS_ZH="" CS_EN=""
cs_fail() { rm -rf "$1"; CS_ZH="$2"; CS_EN="$3"; return 1; }
get_cardsmith() {
    local ext="$DATA_DIR/default-user/extensions" dest tmp f
    dest="$ext/SillyTavern-Cardsmith"
    step "下载写卡助手 Cardsmith" "Downloading Cardsmith"
    new_tmp; tmp="$TMP_NEW"
    # 用最新发布的版本号（v1.2.3），这样所有文件都来自同一个版本；jsDelivr 对 @main 会缓存好几个小时，
    # 新旧文件混在一起扩展就打不开。查不到版本号才退回 main。
    local ref=main ver=""
    if fetch_quiet "$tmp/versions.json" "https://data.jsdelivr.com/v1/package/gh/$CARDSMITH_REPO"; then
        ver="$(tr -d ' \t\r\n' < "$tmp/versions.json" | sed -n 's/.*"versions":\["\([0-9][0-9.]*\)".*/\1/p')"
        [ -n "$ver" ] && ref="v$ver"
    fi
    # shellcheck disable=SC2046
    if ! fetch_quiet "$tmp/files.txt" $(gh_urls "$CARDSMITH_REPO" "$ref" files.txt); then
        cs_fail "$tmp" "下载失败，请检查网络后再试一次。" "Download failed. Check the network and try again."; return 1
    fi
    mkdir -p "$tmp/new"
    while IFS= read -r f || [ -n "$f" ]; do
        f="$(printf '%s' "$f" | tr -d '\r')"
        case "$f" in ''|*..*|/*) continue ;; esac
        mkdir -p "$tmp/new/$(dirname "$f")"
        # shellcheck disable=SC2046
        if ! fetch_quiet "$tmp/new/$f" $(gh_urls "$CARDSMITH_REPO" "$ref" "$f"); then
            cs_fail "$tmp" "下载 $f 失败，请检查网络后再试一次。" "Could not download $f. Check the network and try again."; return 1
        fi
    done < "$tmp/files.txt"
    [ -s "$tmp/new/manifest.json" ] || { cs_fail "$tmp" "下载的文件不完整，请再试一次。" "The download is incomplete. Try again."; return 1; }
    mkdir -p "$ext"
    rm -rf "$dest.old"
    [ -d "$dest" ] && mv "$dest" "$dest.old"
    mv "$tmp/new" "$dest" || { [ -d "$dest.old" ] && mv "$dest.old" "$dest"; cs_fail "$tmp" "装不进扩展文件夹。" "Could not write to the extensions folder."; return 1; }
    rm -rf "$dest.old" "$tmp"
    state_set CARDSMITH "done"
    local v
    v="$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$dest/manifest.json" | head -n 1)"
    ok "写卡助手 Cardsmith $v 已装好" "Cardsmith $v is installed"
}

cmd_cardsmith() {
    is_installed || die "酒馆还没装好，请重新运行安装命令。" "SillyTavern is not installed yet."
    if [ -d "$DATA_DIR/default-user/extensions/SillyTavern-Cardsmith/.git" ]; then
        info "Cardsmith 是在酒馆里用「Install extension」装的。请在酒馆的扩展面板里点「Manage extensions」更新它。" \
             "Cardsmith was installed from inside SillyTavern. Update it there: Extensions, Manage extensions."
        return 0
    fi
    detect_system
    choose_sources
    get_cardsmith || die "$CS_ZH" "$CS_EN"
    info "酒馆开着的话，刷新一下网页。然后点输入框旁边的魔法棒，选「Cardsmith: Story Bible」。" \
         "If SillyTavern is open, refresh the page. Then click the magic wand next to the message box and choose \"Cardsmith: Story Bible\"."
}

# 安装、更新酒馆时顺手装好或更新写卡助手。它只是附带的：下载失败提醒一句就接着走，绝不拖垮安装。
# 装过一次以后被用户删掉的，不再自己装回来；在酒馆里装的（有 .git）也不碰。
# $1 = new：还没装过就装上（安装时）；不给就只更新已经有的（更新时）
bundle_cardsmith() {
    [ "${EST_NO_CARDSMITH:-}" = 1 ] && return 0
    local dest="$DATA_DIR/default-user/extensions/SillyTavern-Cardsmith"
    [ -d "$dest/.git" ] && return 0
    if [ ! -d "$dest" ]; then
        [ "${1:-}" = new ] && [ "$(state_get CARDSMITH)" != "done" ] || return 0
    fi
    get_cardsmith || warn "写卡助手这次没装上，不影响用酒馆。以后可以在工具箱里选 10 再装。" \
        "Cardsmith could not be installed this time; SillyTavern works without it. Choose 10 in the toolbox to try again."
    return 0
}

# ------------------------------------------------------------- 菜单 ---

cmd_menu() {
    printf '\033]0;%s\007' "$(t "酒馆工具箱" "SillyTavern Toolbox")"
    while true; do
        clear 2>/dev/null
        cat <<EOF

  ==============  $(t "酒馆工具箱" "SillyTavern Toolbox")  ==============
  $(t "酒馆版本" "Version"): $(st_version)    $(t "工具箱" "Toolbox"): $EST_VERSION

   1) $(t "启动酒馆" "Start SillyTavern")
   2) $(t "检查更新" "Check for updates")
   3) $(t "备份聊天记录和设置" "Back up data")
   4) $(t "打开数据文件夹（角色卡、聊天记录在这里）" "Open the data folder")
   5) $(t "从别的酒馆导入聊天记录" "Import data from another SillyTavern")
   6) $(t "从备份恢复" "Restore from a backup")
   7) $(t "诊断（出问题时用，生成报告）" "Diagnose (creates a report)")
   8) $(t "退回上一个版本" "Roll back to the previous version")
   9) $(t "卸载" "Uninstall")
  10) $(t "安装或更新写卡助手 Cardsmith" "Install or update Cardsmith (card-writing helper)")
   0) $(t "退出" "Quit")

EOF
        printf '  %s ' "$(t "输入数字后按回车：" "Choose:")"
        local c
        read -r c || exit 0
        case "$c" in
            1) cmd_start ;;
            2) cmd_update; pause ;;
            3) cmd_backup; pause ;;
            4) if [ "$PLATFORM" = termux ]; then
                   info "$DATA_DIR/default-user"
                   pause
               elif [ -d "$DATA_DIR/default-user" ]; then
                   show_path "$DATA_DIR/default-user"
               else
                   show_path "$DATA_DIR"
               fi ;;
            5) offer_import menu; pause ;;
            6) cmd_restore; pause ;;
            7) cmd_doctor; pause ;;
            8) cmd_rollback; pause ;;
            9) cmd_uninstall; pause ;;
            10) cmd_cardsmith; pause ;;
            0|q|Q) exit 0 ;;
        esac
    done
}

# ------------------------------------------------------------- 安装 ---

# 安装文件夹以后会被整个删掉（卸载），所以绝不能是用户文件夹、它的上一层，或者根目录
safe_home() {
    # 根目录去掉末尾的 / 就空了，在这里挡住
    local h="${EST_HOME%/}"
    case "$h" in /*) ;; *) return 1 ;; esac
    case "$HOME/" in "$h"/*) return 1 ;; esac
    return 0
}

# 这个文件夹里已经有别的东西，而且不是我们装的（以前装到一半的会留下 state.env 或者锁）
foreign_home() {
    [ -d "$EST_HOME" ] && [ -n "$(ls -A "$EST_HOME" 2>/dev/null)" ] || return 1
    [ ! -e "$MARKER" ] && [ ! -e "$STATE" ] && [ ! -e "$EST_HOME/.lock" ]
}

cmd_install() {
    printf '\033]0;%s\007' "$(t "安装酒馆 SillyTavern" "Installing SillyTavern")"
    cat <<EOF

  ================================================
$(t "      酒馆 SillyTavern 一键安装" "      SillyTavern one-click installer")
$(t "      不需要管理员密码，全程大约 2～5 分钟" "      No admin password needed, about 2-5 minutes")
  ================================================
EOF
    # 加了 sudo 的话，装出来的文件都归管理员，以后双击图标（普通身份）就打不开、更新不了
    if [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ]; then
        err "请不要在命令前面加 sudo。去掉 sudo，重新粘贴原来那一行就行。" \
            "Please run this without sudo: paste the original line again, as is."
        pause
        exit 1
    fi
    detect_system
    step "检查$MACHINE" "Checking $MACHINE"
    info "$SYS_DESC"
    if [ -n "$UNSUPPORTED" ]; then
        # 再运行一次也没用，别走 die 的那套提示
        err "$UNSUPPORTED"
        pause
        exit 1
    fi
    [ "$NODE_MAJOR" = 20 ] && warn "系统比较旧，只能用 Node.js 20（已停止维护），建议升级 macOS。" \
        "Old macOS: falling back to Node.js 20, which is end-of-life."
    [ "$PLATFORM" = termux ] && termux_source_hint
    if [ -z "$FREE_MB" ]; then
        warn "查不到还剩多少空间，先接着装（至少要 1.5 GB）。" "Could not read free disk space; continuing (1.5 GB is needed)."
    elif [ "$FREE_MB" -lt 1500 ]; then
        die "硬盘空间不够，至少需要 1.5 GB，现在只剩 ${FREE_MB} MB。" \
            "Not enough disk space: need 1.5 GB, have ${FREE_MB} MB."
    fi
    if ! safe_home || foreign_home; then
        err "不能装在 ${EST_HOME}：卸载时会删掉整个文件夹。请把 EST_HOME 设成一个新的、单独的文件夹，要写完整路径。" \
            "Cannot install into $EST_HOME: uninstalling deletes the whole folder. Set EST_HOME to a new folder of its own, as a full path."
        pause
        exit 1
    fi
    if is_installed; then
        st_running_port >/dev/null && die "酒馆正在运行。请先关掉酒馆的窗口，再来安装。" "SillyTavern is running. Close it first."
        ok "之前已经装过（$(st_version)），这次会检查更新并修复" "Already installed ($(st_version)); updating and repairing"
    fi
    if ! { mkdir -p "$EST_HOME" 2>/dev/null && writable_dir "$EST_HOME" >/dev/null; }; then
        err "安装文件夹写不进去：${EST_HOME}。多半是以前加 sudo 装过。" "Cannot write to the install folder: $EST_HOME (often left by an earlier sudo install)."
        info "修法：在终端里运行下面这一行（会问开机密码），然后重新安装：" "Fix: run this line in the terminal (it asks for your login password), then install again:"
        printf '\n    sudo chown -R "$(id -un)" "%s"\n' "$EST_HOME"
        pause
        exit 1
    fi
    lock
    ok "可以安装" "Ready to install"

    choose_sources
    install_self
    install_node
    install_st
    write_config
    seed_tokenizers
    [ -d "$DATA_DIR/default-user" ] || offer_import
    bundle_cardsmith new
    make_shortcuts
    state_set SETUP "done"
    unlock

    local done_msg
    case "$PLATFORM" in
        mac) done_msg="$(t "  安装完成！以后双击桌面上的「酒馆 SillyTavern」就能用。" \
                 "  Done! Double-click \"SillyTavern\" on your Desktop to start it.")" ;;
        linux) done_msg="$(t "  安装完成！以后在应用菜单里打开「酒馆 SillyTavern」就能用。" \
                   "  Done! Open \"SillyTavern\" from your applications menu to start it.")" ;;
        termux) done_msg="$(t "  安装完成！以后打开 Termux，输入 tavern 按回车就能用。" \
                    "  Done! Open Termux and run tavern to start it.")" ;;
    esac
    [ -n "$SHORTCUT_FAILED" ] && done_msg="$(t "  安装完成！以后在「SillyTavern-Easy」文件夹里双击「酒馆 SillyTavern」就能用。" \
        "  Done! Double-click \"SillyTavern\" in the SillyTavern-Easy folder to start it.")"
    printf '\n  %s================================================%s\n' "$C_G" "$C_0"
    printf '  %s%s%s\n' "$C_G" "$done_msg" "$C_0"
    printf '  %s================================================%s\n' "$C_G" "$C_0"
    if [ "${EST_NO_START:-}" = 1 ]; then return 0; fi
    if ask "现在就启动酒馆吗？" "Start SillyTavern now?" y; then
        cmd_start
    fi
}

usage() {
    cat <<EOF
Easy SillyTavern $EST_VERSION ($PLATFORM)
usage: easy-st.sh [install|start|menu|update|backup|restore|import|doctor|rollback|repair|uninstall|cardsmith]
EOF
}

main() {
    local cmd="${1:-}"
    trap on_exit EXIT
    if [ -z "$cmd" ]; then
        # 装到一半被打断的，再运行一次要接着装，不能直接进工具箱（桌面图标还没放呢）
        if setup_done && [ -f "$SELF" ]; then cmd=menu; install_self; else cmd=install; fi
    fi
    case "$cmd" in
        install)   cmd_install ;;
        start)     detect_system; cmd_start ;;
        menu)      detect_system; cmd_menu ;;
        update)    cmd_update; pause ;;
        backup)    cmd_backup ;;
        import)    detect_system; offer_import menu ;;
        restore)   cmd_restore ;;
        doctor)    cmd_doctor ;;
        rollback)  cmd_rollback ;;
        repair)    cmd_repair ;;
        uninstall) cmd_uninstall ;;
        cardsmith) cmd_cardsmith ;;
        version|-v|--version) echo "$EST_VERSION" ;;
        *) usage; exit 2 ;;
    esac
}

main "$@"
exit $?
