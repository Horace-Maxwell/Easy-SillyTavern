#!/bin/bash
# 不联网、几秒钟跑完的小测试：搬扩展、换程序、备份恢复、锁、脱敏这些容易弄丢东西的地方。
# 真的装一遍的测试在 smoke.sh。
#
#   bash tests/unit.sh

set -u

script="$(cd "$(dirname "$0")/.." && pwd)/mac/easy-st.sh"
work="$(mktemp -d)"
trap 'rm -rf "${work:?}"' EXIT
export HOME="$work/home" EST_HOME="$work/home/酒馆 测试" EST_DESKTOP="$work/home/Desktop" EST_LANG=zh
mkdir -p "$EST_HOME" "$EST_DESKTOP"
unset EST_ANSWERS EST_YES https_proxy HTTPS_PROXY all_proxy ALL_PROXY

fails=0
pass() { printf 'ok    %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; fails=$((fails + 1)); }
check() { local what="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$what"; else fail "$what"; fi; }
refuse() { local what="$1"; shift; if "$@" >/dev/null 2>&1; then fail "$what"; else pass "$what"; fi; }

# 去掉最后真的开始干活的两行，剩下的函数拿来单独测。
# 每一项都在子进程里跑：die 会 exit，不能带着测试一起退
sed -e '/^main "\$@"$/d' -e '/^exit \$?$/d' "$script" > "$work/lib.sh"
in_script() { bash -c '. "$1"; shift; trap on_exit EXIT; detect_system; "$@"' lib "$work/lib.sh" "$@" < /dev/null; }
snippet() { bash -c '. "$1"; trap on_exit EXIT; detect_system; eval "$2"' lib "$work/lib.sh" "$1" < /dev/null; }

app="$EST_HOME/app"
third="$app/public/scripts/extensions/third-party"
new_third="$app.new/public/scripts/extensions/third-party"
prev_third="$app.prev/public/scripts/extensions/third-party"
fake_app() { # 文件夹 版本
    mkdir -p "$1/public/scripts/extensions/third-party" "$1/plugins"
    echo x > "$1/server.js"
    printf '{\n    "version": "%s"\n}\n' "$2" > "$1/package.json"
    echo '{}' > "$1/plugins/package.json"
}

# ------------------------------------------------- 用户装的扩展不能丢 ---

fake_app "$app" 1.0.0
fake_app "$app.new" 2.0.0
mkdir -p "$third/我的 扩展" "$app/plugins/my-plugin" "$third/both" "$new_third/both"
echo mine > "$third/我的 扩展/manifest.json"
echo old > "$third/both/manifest.json"
echo new > "$new_third/both/manifest.json"
echo p > "$app/plugins/my-plugin/index.js"
in_script keep_addons "$app" "$app.new" > /dev/null
check "更新时带上给所有用户装的扩展" grep -q mine "$new_third/我的 扩展/manifest.json"
check "更新时带上服务器插件" test -f "$app.new/plugins/my-plugin/index.js"
check "新版本自带的不被旧的盖掉" grep -q new "$new_third/both/manifest.json"
check "旧程序里的还在，退回时用得上" test -f "$third/我的 扩展/manifest.json"
refuse "不留下半个扩展" test -e "$new_third/.我的 扩展.part"

# 0.4.0 更新时弄丢的，上一个版本里还有，捡回来一次，只捡一次
fake_app "$app.prev" 0.9.0
mkdir -p "$prev_third/lost" && echo l > "$prev_third/lost/manifest.json"
in_script rescue_addons > /dev/null
check "捡回上次更新落下的扩展" test -f "$third/lost/manifest.json"
rm -rf "${third:?}/lost"
in_script rescue_addons > /dev/null
refuse "以后用户删掉的不会又冒出来" test -e "$third/lost"

# --------------------------------------------------- 退回、中途被打断 ---

mkdir -p "$third/after" && echo a > "$third/after/manifest.json"
snippet 'cmd_rollback' > /dev/null
check "退回到上一个版本" grep -q 0.9.0 "$app/package.json"
check "原来的版本留着，可以再退回去" grep -q 1.0.0 "$app.prev/package.json"
check "退回后新装的扩展还在" test -f "$third/after/manifest.json"

# 新工具箱记过一次以后，旧工具箱（0.4.0）又更新了一次：它换程序时不带扩展
in_script rescue_addons > /dev/null
rm -rf "${app:?}.prev" && mv "$app" "$app.prev" && fake_app "$app" 1.1.0
in_script rescue_addons > /dev/null
check "旧工具箱后来再弄丢的也捡回来" test -f "$third/after/manifest.json"
mv "$app.prev" "$app.rollback"
in_script restore_app
check "退回时断在最后一步，上一个版本还在" test -f "$app.prev/server.js"
rm -rf "${app:?}" && mv "$app.prev" "$app"
fake_app "$app.prev" 1.0.0

mv "$app" "$app.parked"
in_script restore_app
check "换程序时断电，旧程序放回原位" grep -q 1.0.0 "$app/package.json"
rm -rf "${app:?}.parked" && mv "$app" "$app.prev"
in_script cmd_start > /dev/null 2>&1
check "换程序时断电，直接点启动也会放回来" grep -q 1.0.0 "$app/package.json"

# ------------------------------------------------------------ 备份恢复 ---

data="$EST_HOME/data/default-user"
chat="$data/chats/alice/a.jsonl"
mkdir -p "$data/chats/alice" "$data/characters"
echo original > "$chat"
for i in 1 2 3 4 5 6; do head -c 200000 /dev/urandom > "$data/characters/$i.png"; done
echo 'a: 1' > "$EST_HOME/config.yaml"
[ "$(uname -s)" = Darwin ] && xattr -w com.apple.metadata:test x "$data/characters/1.png"
f="$(in_script do_backup manual)"
check "备份做好了" test -s "$f"
tar -tzf "$f" > "$work/list.txt"
check "备份里有角色卡" grep -q 'characters/1.png' "$work/list.txt"
# Mac 的 tar 列清单时会把「._名字」藏起来，要直接看包里的内容
refuse "备份里没有 Mac 的附加信息文件" sh -c 'gzip -dc "$1" | LC_ALL=C grep -a -q "\._1\.png"' sh "$f"
case "$(ls -l "$f")" in -rw-------*) pass "备份只有自己读得到" ;; *) fail "备份只有自己读得到" ;; esac

# 传到一半断掉的备份：放在桌面上，日期最新，是列表里的第一个
half="$EST_DESKTOP/SillyTavern-backup-20300101-000000.tar.gz"
head -c 500000 "$f" > "$half"
rm -f "$f"
echo untouched > "$chat"
EST_ANSWERS=1 in_script cmd_restore > "$work/half.log" 2>&1
check "没传完的备份会被认出来" grep -q '不完整' "$work/half.log"
check "没传完的备份不会动现在的数据" grep -q untouched "$chat"
refuse "失败后不留下解到一半的文件" test -e "$EST_HOME/.restore"
refuse "失败后锁放开了" test -e "$EST_HOME/.lock"
rm -f "$half"

# 现在的数据备份不了，就不能往下覆盖。拿一个文件占住 backups 的位置来模拟
mkdir -p "$work/other/default-user/chats/alice"
echo imported > "$work/other/default-user/chats/alice/a.jsonl"
mv "$EST_HOME/backups" "$work/backups.parked"
: > "$EST_HOME/backups"
in_script import_data "$work/other" > "$work/import.log" 2>&1
check "备份不了就不导入" grep -q untouched "$chat"
rm -f "$EST_HOME/backups"
in_script import_data "$work/other" > /dev/null 2>&1
check "能备份时照常导入" grep -q imported "$chat"

# 挨个试着恢复时，不能把别的备份挤掉
rm -f "$EST_HOME"/backups/*
for i in 1 2 3 4 5; do echo x > "$EST_HOME/backups/auto-2020010$i-000000.tar.gz"; done
for i in 1 2 3 4 5; do echo x > "$EST_HOME/backups/before-2020010$i-000000.tar.gz"; done
in_script import_data "$work/other" > /dev/null 2>&1
check "恢复、导入不会挤掉更新前的自动备份" test -f "$EST_HOME/backups/auto-20200101-000000.tar.gz"
check "备份没有留下半成品" test -z "$(ls "$EST_HOME"/backups/*.part 2>/dev/null)"

# ---------------------------------------------------------------- 锁 ---

lock_dir="$EST_HOME/.lock"
sleep 60 &
other=$!
mkdir -p "$lock_dir" && echo "$other" > "$lock_dir/pid"
check "锁里的进程号已经是别的程序时，可以接手" in_script lock
kill "$other" 2>/dev/null
wait "$other" 2>/dev/null
mkdir -p "$lock_dir" && echo "$$" > "$lock_dir/pid"
refuse "另一个安装真的在跑时要被挡住" in_script lock
check "被挡住的那个不会删掉别人的锁" test -f "$lock_dir/pid"
rm -f "$lock_dir/pid" && rmdir "$lock_dir"

# ------------------------------------------------------------ 安装位置 ---

home_is() { EST_HOME="$1" bash -c '. "$1"; "$2"' lib "$work/lib.sh" "$2"; }
refuse "不能装在用户文件夹" home_is "$HOME" safe_home
refuse "不能装在用户文件夹的上一层" home_is "$work" safe_home
refuse "不能装在根目录" home_is / safe_home
refuse "不能是相对路径" home_is here safe_home
check "默认位置可以装" in_script safe_home
mkdir -p "$work/photos" && echo x > "$work/photos/a.jpg"
check "认得出别人的文件夹" home_is "$work/photos" foreign_home
refuse "自己装到一半的文件夹可以接着装" in_script foreign_home

# 下载缓存给了一份旧脚本时，不能把新的工具箱换掉
sed 's/^EST_VERSION=.*/EST_VERSION="99.0.0"/' "$script" > "$EST_HOME/easy-st.sh"
in_script install_self
check "旧的安装脚本不会盖掉新的工具箱" grep -q '^EST_VERSION="99.0.0"' "$EST_HOME/easy-st.sh"

# ------------------------------------------------- 报告里不能有的东西 ---

for level in 0 1; do
    printf 'logging:\n  minLogLevel: %s\n' "$level" > "$EST_HOME/config.yaml"
    mkdir -p "$EST_HOME/logs" && echo OLDCHAT > "$EST_HOME/logs/st-20200101-000000.log"
    in_script quiet_logs
    check "日志级别 $level 改成只记警告，旧记录清掉" test "$(grep -c 'minLogLevel: 2' "$EST_HOME/config.yaml")$(ls "$EST_HOME/logs" | wc -l | tr -d ' ')" = 10
done

cat > "$work/log.txt" <<'LOG'
[Request Proxy] Proxy URL is used: http://me:PROXYPASS@127.0.0.1:7890/
two http://a:PASS1@h/ and socks5://b:PA@SS2@h:1/
Error: 401 Incorrect API key provided: sk-proj-SECRETKEY1234567890abcd
GET https://generativelanguage.googleapis.com/v1?key=GOOGLESECRET&x=1
Authorization: Bearer BEARERSECRET.abc
key pplx-SECRETabcdefgh12345678 is not valid
Image caption: CAPTIONTEXT
Multimodal captioning response {
  content: 'CHATTEXT one',
    'CHATTEXT two'
}
Error: connect ECONNREFUSED 127.0.0.1:443
    at TCPConnectWrap.afterConnect (node:net:1555:16)
  code: 'ECONNREFUSED',
LOG
snippet "scrub_log < '$work/log.txt' | redact" > "$work/clean.txt"
refuse "密码、密钥、图片描述都去掉了" grep -qE 'PROXYPASS|PASS1|SS2|SECRET|CAPTIONTEXT|CHATTEXT' "$work/clean.txt"
check "代理地址本身留着" grep -q '127.0.0.1:7890' "$work/clean.txt"
check "错误码留着" grep -q "code: 'ECONNREFUSED'" "$work/clean.txt"
check "出错的位置留着" grep -q 'afterConnect' "$work/clean.txt"

# ---------------------------------------------------------------- 杂项 ---

check "0.10.0 比 0.9.9 新" in_script version_gt 0.10.0 0.9.9
refuse "一样的版本不算新" in_script version_gt 0.5.0 0.5.0
snippet 'state_set A 1; state_set B 2; state_set A 3' > /dev/null
check "记录可以改写" test "$(snippet 'printf "%s,%s" "$(state_get A)" "$(state_get B)"')" = "3,2"
check "工具箱自己设的代理，下次会重新看" test -z "$(snippet 'PROXY_URL=http://127.0.0.1:1; PROXY_SRC=system; apply_proxy; PLATFORM=linux; detect_proxy; printf %s "$PROXY_URL$https_proxy"' 2>/dev/null)"
check "环境变量里的代理也补上，npm 才认" test "$(HTTPS_PROXY=127.0.0.1:7890 snippet 'detect_proxy; printf %s "$HTTPS_PROXY"')" = "http://127.0.0.1:7890"
check "代理没写 http:// 时补上" test "$(https_proxy=127.0.0.1:7890 snippet 'detect_proxy; printf %s "$PROXY_URL"')" = "http://127.0.0.1:7890"

backups="$EST_HOME/backups"
rm -rf "${backups:?}" && mkdir -p "$backups"
echo half > "$backups/manual-x.tar.gz.part"
snippet 'lock; unlock' > /dev/null
refuse "没做完的备份下次清掉" test -e "$backups/manual-x.tar.gz.part"
# 挨个试几份备份：第一份「恢复前」里才是今天的聊天
for i in 1 2 3 4 5 6; do echo x > "$backups/before-new$i.tar.gz"; echo x > "$backups/before-old$i.tar.gz"; touch -t 20190101000$i "$backups/before-old$i.tar.gz"; done
snippet 'keep_newest before 3 14'
check "两周内的恢复前备份都留着，更早的删掉" test "$(ls "$backups")" = "$(for i in 1 2 3 4 5 6; do echo "before-new$i.tar.gz"; done)"

mkdir -p "$HOME/Downloads/SillyTavern-release/data/default-user"
check "认得从 GitHub 下载解开的酒馆" test "$(in_script find_old_data)" = "$HOME/Downloads/SillyTavern-release/data"

# 有文件删不掉（这里让 rm 之后又冒出一个文件夹），以后重装时不能当成别人的文件夹
touch "$EST_HOME/.easy-sillytavern"
EST_ANSWERS="n y" snippet 'rm() { command rm "$@"; mkdir -p "$EST_HOME/stuck"; }; cmd_uninstall' > /dev/null 2>&1
check "卸载时有文件删不掉，还说得清是谁的" test -d "$EST_HOME/stuck"
refuse "以后还能重装" in_script foreign_home

echo ""
if [ "$fails" -eq 0 ]; then echo "全部通过"; else echo "$fails 项没通过"; exit 1; fi
