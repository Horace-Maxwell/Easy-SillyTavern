#!/bin/bash
# 重录 README 里的安装录屏：真的在这台 Mac 上从头装一遍（装在临时文件夹里，不碰已有的安装），
# 录下终端，剪到酒馆启动完成为止，再渲染成 GIF。
#
#   bash docs/assets/src/record.sh zh    # → docs/assets/install-mac.gif
#   bash docs/assets/src/record.sh en    # → docs/assets/install-mac-en.gif
#
# 需要 asciinema、agg、expect（brew install asciinema agg）。
# 临时目录放在 /Users/Shared 下：路径里没有用户名，提示符是「$ 」，画面里不会出现用户名、主机名。
# 录之前关掉自己开着的酒馆，免得 8000 端口被占。
set -eu

lang="${1:-zh}"
here="$(cd "$(dirname "$0")" && pwd)"
assets="$(dirname "$here")"
cmd='bash -c "$(curl -fsSL -m 30 https://fastly.jsdelivr.net/gh/Horace-Maxwell/Easy-SillyTavern@main/mac/easy-st.sh || curl -fsSL -m 60 https://raw.githubusercontent.com/Horace-Maxwell/Easy-SillyTavern/main/mac/easy-st.sh)"'

case "$lang" in
    zh) suffix=""; locale=zh_CN.UTF-8; ask_start="现在就启动酒馆吗"; ask_enter="回车" ;;
    en) suffix="-en"; locale=en_US.UTF-8; ask_start="Start SillyTavern now"; ask_enter="Enter" ;;
    *) echo "usage: record.sh zh|en" >&2; exit 2 ;;
esac

rec_bin="$(command -v asciinema)" || { echo "先装 asciinema：brew install asciinema agg" >&2; exit 1; }
work="/Users/Shared/est-demo-$lang"
rm -rf "$work"
mkdir -p "$work/home/Desktop"
printf "PS1='\$ '\n" > "$work/demo.rc"
cp "$here/drive.exp" "$work/drive.exp"

# 干净的环境：没有 Homebrew、没有代理设置，和一台新 Mac 差不多
(cd "$work/home" && env -i HOME="$work/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TERM=xterm-256color \
    LANG="$locale" EST_LANG="$lang" BASH_SILENCE_DEPRECATION_WARNING=1 EST_NO_BROWSER=1 \
    "$rec_bin" rec --quiet --overwrite --window-size 104x30 --idle-time-limit 2 \
    -c "/usr/bin/expect '$work/drive.exp' '$cmd' '$work/demo.rc' '$ask_start' '$ask_enter'" "$work/raw.cast")

# 剪到「Go to: http://127.0.0.1:8000」那一行，最后一帧停 3 秒
python3 - "$work/raw.cast" "$here/install-mac$suffix.cast" <<'EOF'
import json, sys
lines = open(sys.argv[1]).read().splitlines()
head = json.loads(lines[0])
# 文件头里记着录制时的命令和路径，不留
for k in ("command", "timestamp", "env"):
    head.pop(k, None)
out = [json.dumps(head)]
for line in lines[1:]:
    out.append(line)
    if 'to open SillyTavern' in json.loads(line)[2]:
        out.append(json.dumps([3.0, 'o', '']))
        break
open(sys.argv[2], 'w').write('\n'.join(out) + '\n')
EOF

python3 "$here/open_on_command.py" "$here/install-mac$suffix.cast"

agg --rows 20 --text-font-family "Menlo,PingFang SC" --font-size 22 --theme github-dark --speed 1.4 \
    --idle-time-limit 1.5 --last-frame-duration 4 "$here/install-mac$suffix.cast" "$assets/install-mac$suffix.gif"

# 画面里不该有的东西
if grep -q -F -e "$(id -un)" -e "$(scutil --get LocalHostName 2>/dev/null || hostname)" "$here/install-mac$suffix.cast"; then
    echo "录屏里出现了用户名或主机名，别提交" >&2
    exit 1
fi
rm -rf "$work"
echo "done: $assets/install-mac$suffix.gif"
