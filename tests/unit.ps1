# 工具箱里各个函数的快速测试：不联网、不安装，几秒钟跑完。真的安装一遍的测试在 smoke.ps1。
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\unit.ps1
#
# 没有 Windows 的时候，可以用 PowerShell 7 在 Mac、Linux 上跑：路径里的 \ 会换成 /，Windows 才有的命令用替身。
# 这个文件也要存成带 BOM 的 UTF-8，不然 5.1 读不对中文。

$ErrorActionPreference = 'Continue'
$windows = $env:OS -eq 'Windows_NT'
$work = Join-Path ([IO.Path]::GetTempPath()) ('est 单元 ' + [guid]::NewGuid().ToString('N').Substring(0, 6))
[void][IO.Directory]::CreateDirectory($work)
$sep = [string][IO.Path]::DirectorySeparatorChar
$env:USERPROFILE = "$work${sep}home"
$env:LOCALAPPDATA = "$work${sep}home${sep}Local"
$env:EST_HOME = "$work${sep}home${sep}酒馆 测试"
$env:EST_DESKTOP = "$work${sep}home${sep}Desktop"
$env:EST_PROGRAMS = "$work${sep}home${sep}Programs"
$env:EST_LANG = 'zh'
$env:EST_YES = '1'
$env:EST_NO_BROWSER = '1'
foreach ($d in @($env:EST_DESKTOP, $env:EST_PROGRAMS)) { [void][IO.Directory]::CreateDirectory($d) }

# 只要函数，不要最后「看参数决定干什么」的那一段；exit 改成抛错，测试才接得住
$source = [IO.File]::ReadAllText((Join-Path (Join-Path (Split-Path -Parent $PSScriptRoot) 'windows') 'easy-st.ps1'))
$code = $source.Substring(0, $source.IndexOf('# 没料到的错误也给一句人话')) -replace '\bexit (\d+|\$code)\b', 'throw "EXIT $1"'
if (-not $windows) {
    $code = (@($code -split "`n") | ForEach-Object {
            if ($_ -match '-(not)?match|-replace|-split|match\(|regval|\[\^|HK(LM|CU)|Pattern|Escape|\\\\') { $_ } else { $_ -replace '\\(?=[\w.$`({~''"*])', '/' }
        }) -join "`n"
}
$loaded = "$work${sep}easy-st.ps1"
[IO.File]::WriteAllText($loaded, $code, (New-Object Text.UTF8Encoding $true))
. $loaded
$SCRIPT_PATH = ''
Set-StrictMode -Version 2.0
if (-not $windows) {
    function robocopy.exe { Copy-Item -Path "$($args[0])/*" -Destination (New-Item -ItemType Directory -Force -Path $args[1]).FullName -Recurse -Force; $global:LASTEXITCODE = 1 }
    function cmd.exe { }
    # 盘符只有 Windows 有
    function safe_home { "$env:USERPROFILE/".StartsWith("$EST_HOME/") -eq $false -and $EST_HOME.Length -gt 1 }
}

$script:fails = 0
$script:count = 0
function check([string]$what, $good) {
    $script:count++
    if ($good) { Write-Host "ok    $what" } else { Write-Host "FAIL  $what"; $script:fails++ }
}
function same([string]$what, $have, $want) {
    check $what ([string]$have -ceq [string]$want)
    if ([string]$have -cne [string]$want) { Write-Host "      得到 [$have]"; Write-Host "      应该 [$want]" }
}
# 跑一条命令，返回它怎么结束的：'' 是正常走完，EXIT 1 是停下来了，别的是出了没料到的错
function ends([scriptblock]$what) {
    try { & $what 6>$null | Out-Null; '' } catch { [string]$_.Exception.Message }
}
function put([string]$file, [string]$text = 'x') {
    if (-not $windows) { $file = $file.Replace('\', '/') }
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $file))
    [IO.File]::WriteAllText($file, $text)
}
function has([string]$p) { Test-Path -LiteralPath $p }
function text([string]$p) { if (has $p) { [IO.File]::ReadAllText($(if ($windows) { $p } else { $p.Replace('\', '/') })) } else { '' } }
function fresh { if ($LOCK_HANDLE) { unlock }; if (has $EST_HOME) { [IO.Directory]::Delete($EST_HOME, $true) }; [void][IO.Directory]::CreateDirectory($EST_HOME) }
function names([string]$dir, [string]$like = '*') { (@(Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -like $like } | ForEach-Object { $_.Name } | Sort-Object) -join ' ') }
# 装一份假的酒馆
function fake_app([string]$dir, [string]$ver) { put "$dir\server.js" $ver; put "$dir\package.json" "{`"version`": `"$ver`"}"; put "$dir\node_modules\express\package.json" '{}' }

try {
    # ------------------------------------------------------ 隐私 ---
    same '代理密码不显示' (safe_url 'http://me:p@ss@1.2.3.4:80') 'http://***@1.2.3.4:80'
    same '没写协议的也不显示' (safe_url 'me:pw@1.2.3.4:80') '***@1.2.3.4:80'
    same '没有密码的原样' (safe_url 'socks5://127.0.0.1:7890') 'socks5://127.0.0.1:7890'
    same '记录里的代理密码' (redact 'Proxy URL: http://me:pw@h:1 is set') 'Proxy URL: http://***@h:1 is set'
    same '记录里的密钥' (redact 'bad key sk-proj-abcdefghijkl1234 used') 'bad key *** used'
    same '谷歌的密钥在网址里' (redact 'GET https://g.co/v1?key=AIzaSyA1234567890abcdefghijk&x=1') 'GET https://g.co/v1?key=***&x=1'
    same 'Bearer' (redact 'Authorization: Bearer abc.def') 'Authorization: Bearer ***'
    same '普通的网址不动' (redact 'http://127.0.0.1:8000/ and https://cdn.jsdelivr.net/gh/a/b@1.0/x') 'http://127.0.0.1:8000/ and https://cdn.jsdelivr.net/gh/a/b@1.0/x'
    $kept = @(scrub_log @('SillyTavern 1.20.1', '  code: ''ECONNREFUSED'',', '    at Object.x (file.js:1)', '  message: ''the whole reply''', '  ''a line of the chat''', 'Generated caption: a cat', ('y' * 400)))
    same '记录里留下错误码和调用位置，去掉内容' ($kept.Count) 4
    check '太长的行截断' ($kept[3].Length -lt 320)
    $was = $env:USERPROFILE
    $env:USERPROFILE = 'C:\Users\小 明'
    same '用户名换成 ~' (tilde 'C:\Users\小 明\a "C:\\Users\\小 明\\b" C:/Users/小 明/c file:///C:/Users/%E5%B0%8F%20%E6%98%8E/d') '~\a "~\\b" ~/c file:///~/d'
    $env:USERPROFILE = $was

    # ------------------------------------------------------ 版本号 ---
    check '新的比旧的新' (newer '0.10.0' '0.9.9')
    check '一样不算新' (-not (newer '1.2.3' '1.2.3'))
    check '带 v 的也认' (newer 'v24.13.0' 'v24.9.1')
    check '坏掉的版本号不算新' (-not (newer 'latest' '0.1.0'))

    # ------------------------------------------------------ 代理 ---
    $env:HTTPS_PROXY = '10.0.0.1:7890'
    detect_proxy
    same '环境变量里的代理补上 http://' $PROXY_URL 'http://10.0.0.1:7890'
    same '环境变量本身也补上，npm 才认' $env:HTTPS_PROXY 'http://10.0.0.1:7890'
    $PROXY_SET = $true
    if ($windows) {
        detect_proxy
        check '自己设的环境变量下次会清掉' (-not $env:HTTPS_PROXY)
    }
    clear_proxy

    # ------------------------------------------------------ 安装位置 ---
    check '正常的位置可以装' (safe_home)
    if ($windows) {
        $was = $EST_HOME
        foreach ($bad in @('C:', $env:USERPROFILE, (Split-Path -Parent $env:USERPROFILE), $env:SystemRoot, 'relative')) {
            $EST_HOME = $bad
            check "不能装在 $bad" (-not (safe_home))
        }
        $EST_HOME = $was
    }
    fresh
    check '空文件夹可以装' (-not (foreign_home))
    put "$EST_HOME\别人的文件.txt"
    check '有别的东西的文件夹不能装' (foreign_home)
    state_set 'REGION' 'cn'
    check '装到一半的可以接着装' (-not (foreign_home))

    # ------------------------------------------------------ 锁 ---
    fresh
    put "$APP_DIR.new\half"
    put "$TMP_ROOT\half"
    check '没人占着' (-not (lock_taken))
    lock
    check '拿锁时清掉上次的半成品' (-not (has "$APP_DIR.new") -and -not (has $TMP_ROOT))
    check '自己拿着不算别人占着' (-not (lock_taken))
    $mine = $LOCK_HANDLE
    $LOCK_HANDLE = $null
    check '别的窗口拿着锁看得出来' (lock_taken)
    same '拿不到锁就停下' (ends { lock }) 'EXIT 1'
    same '安装时不让启动' (ends { cmd_start }) 'EXIT 1'
    $LOCK_HANDLE = $mine
    unlock
    check '放开后锁文件没了' (-not (has "$EST_HOME\.lock"))
    put "$EST_HOME\.lock" '4'
    check '旧版留下的锁文件不挡路' (-not (lock_taken))

    # 0.4.0 的锁只是写着进程号的文件：那个窗口还开着就算有人占着，关掉了就不算
    $other = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 60' -PassThru
    put "$EST_HOME\.lock" "$($other.Id)"
    check '旧工具箱正在更新时看得出来' (lock_taken)
    same '旧工具箱正在更新时不插队' (ends { lock }) 'EXIT 1'
    check '也不把它的锁删掉' (has "$EST_HOME\.lock")
    Stop-Process -Id $other.Id -Force
    [void]$other.WaitForExit(10000)
    check '旧工具箱关掉以后就能用了' (-not (lock_taken))

    # ------------------------------------------------------ 记录 ---
    fresh
    state_set 'A' '1'
    state_set 'B' '2'
    state_set 'A' '3'
    same '记录可以改写' "$(state_get 'A'),$(state_get 'B')" '3,2'
    $hold = [IO.File]::Open("$EST_HOME${sep}state.env", 'Open', 'ReadWrite', 'None')
    same '记录被杀毒软件占着时不报错' (ends { state_set 'A' '4' }) ''
    $hold.Dispose()
    same '占着的时候也没弄丢原来的' "$(state_get 'A'),$(state_get 'B')" '3,2'

    # ------------------------------------------------------ 扩展 ---
    fresh
    $third = 'public\scripts\extensions\third-party'
    fake_app $APP_DIR '1.0.0'
    fake_app "$APP_DIR.new" '2.0.0'
    put "$APP_DIR\$third\我的 扩展\index.js" 'mine'
    put "$APP_DIR\$third\shared\index.js" 'old'
    put "$APP_DIR.new\$third\shared\index.js" 'new'
    put "$APP_DIR\plugins\my-plugin\index.js" 'plugin'
    put "$APP_DIR\plugins\single.js" 'single'
    check '带上扩展' (keep_addons $APP_DIR "$APP_DIR.new" 6>$null)
    same '用户装的扩展' (text "$APP_DIR.new\$third\我的 扩展\index.js") 'mine'
    same '新版自带的不覆盖' (text "$APP_DIR.new\$third\shared\index.js") 'new'
    same '服务器插件' (text "$APP_DIR.new\plugins\my-plugin\index.js") 'plugin'
    same '单个文件的插件' (text "$APP_DIR.new\plugins\single.js") 'single'
    [IO.Directory]::Move($APP_DIR, "$APP_DIR.prev")
    restore_app
    same '换到一半断电，旧程序放回来' (text "$APP_DIR\server.js") '1.0.0'
    fake_app "$APP_DIR.prev" '0.9.0'
    put "$APP_DIR.prev\$third\lost\index.js" 'lost'
    rescue_addons 6>$null
    same '旧工具箱弄丢的扩展捡回来' (text "$APP_DIR\$third\lost\index.js") 'lost'
    [IO.Directory]::Delete((Resolve-Path -LiteralPath "$APP_DIR\$third\lost").ProviderPath, $true)
    rescue_addons 6>$null
    check '只捡一次，用户删掉的不再回来' (-not (has "$APP_DIR\$third\lost"))
    # 新工具箱记过一次以后，旧工具箱（0.4.0）又更新了一次：它换程序时不带扩展
    put "$APP_DIR\$third\mine\index.js" 'mine'
    [IO.Directory]::Delete((Resolve-Path -LiteralPath "$APP_DIR.prev").ProviderPath, $true)
    [IO.Directory]::Move($APP_DIR, "$APP_DIR.prev")
    fake_app $APP_DIR '1.1.0'
    rescue_addons 6>$null
    same '旧工具箱后来再弄丢的也捡回来' (text "$APP_DIR\$third\mine\index.js") 'mine'
    [IO.Directory]::Move("$APP_DIR.prev", "$APP_DIR.rollback")
    restore_app
    check '退回时断在最后一步，上一个版本还在' (has "$APP_DIR.prev\server.js")

    # ------------------------------------------------------ 换版本 ---
    # 下载、校验、解压、npm 都用替身，只看换文件夹这一段
    $stub = "$work${sep}node-stub" + $(if ($windows) { '.cmd' } else { '' })
    put $stub $(if ($windows) { "@exit /b 0`r`n" } else { "#!/bin/sh`nexit 0`n" })
    if (-not $windows) { chmod +x $stub }
    $script:latest = '2.0.0'
    function st_latest_meta { @{ Version = $script:latest; Url = 'https://x/st.tgz'; Sri = 'sha512-x' } }
    function fetch([string]$dest, [string[]]$urls, [switch]$Quiet) { put $dest 'x'; $true }
    function verify_integrity { $true }
    function extract_tgz([string]$file, [string]$dest, [int]$strip) { fake_app $dest $script:latest; $true }
    function npm_env { }
    $NODE = $stub
    fresh
    fake_app $APP_DIR '1.0.0'
    put "$APP_DIR\$third\mine\index.js" 'mine'
    put "$DATA_DIR\default-user\chats\a.jsonl" 'chat'
    same '更新走完' (ends { install_st -Backup }) ''
    same '换上新版本' (st_version) '2.0.0'
    same '旧版本留着' (st_version "$APP_DIR.prev") '1.0.0'
    same '扩展还在' (text "$APP_DIR\$third\mine\index.js") 'mine'
    check '更新前备份过' (names $BACKUP_DIR 'auto-*.zip')
    $before = names $BACKUP_DIR
    same '已经是最新版' (ends { install_st -Backup }) ''
    same '没换版本就不备份' (names $BACKUP_DIR) $before
    same '修复' (ends { install_st 'force' }) ''
    same '修复不丢上一个版本' (st_version "$APP_DIR.prev") '1.0.0'
    check '修复不留垃圾' (-not (has "$APP_DIR.broken") -and -not (has "$APP_DIR.new"))
    same '退回' (ends { cmd_rollback }) ''
    same '退回到旧版本' (st_version) '1.0.0'
    same '再退一次回到新版本' "$(ends { cmd_rollback })$(st_version)" '2.0.0'
    check '锁放开了' (-not (has "$EST_HOME\.lock"))
    $script:latest = '3.0.0'
    function verify_integrity { $false }
    same '校验不通过就停下' (ends { install_st }) 'EXIT 1'
    same '原来的版本没动' (st_version) '2.0.0'
    $NODE = "$NODE_DIR\node.exe"

    # ------------------------------------------------------ 备份 ---
    fresh
    put "$DATA_DIR\default-user\chats\小红\第一次 见面.jsonl" 'keep me'
    put "$DATA_DIR\_cache\big.bin" 'cache'
    put $CONFIG 'port: 1'
    $f = do_backup 'manual'
    check '备份成功' ($f -and (has $f))
    check '备份能打开' (backup_ok $f)
    check '不留半成品' (-not (names $BACKUP_DIR '*.part'))
    check '里面是中文文件名，没有缓存' (& { $z = [IO.Compression.ZipFile]::OpenRead($f); try { $n = @($z.Entries | ForEach-Object { $_.FullName }); ($n -contains 'data/default-user/chats/小红/第一次 见面.jsonl') -and ($n -contains 'config.yaml') -and -not ($n -match '_cache') } finally { $z.Dispose() } })
    if ($windows) {
        $hold = [IO.File]::Open("$DATA_DIR\default-user\open.json", 'Create', 'ReadWrite', 'Read')
        [void](do_backup 'manual')
        same '酒馆正写着的文件也备份得上' $BACKUP_SKIPPED 0
        $hold.Dispose()
        $hold = [IO.File]::Open("$DATA_DIR\default-user\open.json", 'Create', 'ReadWrite', 'None')
        [void](do_backup 'manual' 6>$null)
        same '完全打不开的文件数出来' $BACKUP_SKIPPED 1
        same '备份不全就不卸载' "$(put $MARKER; ends { cmd_uninstall })$(has $DATA_DIR)" 'EXIT 1True'
        $hold.Dispose()
    }
    foreach ($i in 1..7) { put "$BACKUP_DIR\auto-2020010$i-000000.zip"; (Get-Item -LiteralPath "$BACKUP_DIR\auto-2020010$i-000000.zip").LastWriteTime = "2020-01-0$i" }
    [void](do_backup 'auto')
    same '自动备份只留 5 份' (@(Get-ChildItem -LiteralPath $BACKUP_DIR | Where-Object { $_.Name -like 'auto-*' }).Count) 5

    put "$BACKUP_DIR\manual-x.zip.part"
    lock
    unlock
    check '没做完的备份下次清掉' (-not (names $BACKUP_DIR '*.part'))
    # 挨个试几份备份：第一份「恢复前」里才是今天的聊天
    foreach ($i in 1..6) { put "$BACKUP_DIR\before-2020010$i-000000.zip" }
    foreach ($i in 1..5) { put "$BACKUP_DIR\before-2019010$i-000000.zip"; (Get-Item -LiteralPath "$BACKUP_DIR\before-2019010$i-000000.zip").LastWriteTime = "2019-01-0$i" }
    prune $BACKUP_DIR 'before-*.zip' 3 14
    same '两周内的恢复前备份都留着，更早的删掉' (@(Get-ChildItem -LiteralPath $BACKUP_DIR | Where-Object { $_.Name -like 'before-2020*' }).Count) 6
    same '更早的删掉了' (names $BACKUP_DIR 'before-2019*') ''

    # ------------------------------------------------------ 恢复 ---
    fresh
    put "$DATA_DIR\default-user\chats\a.jsonl" 'old chat'
    put "$DATA_DIR\default-user\characters\._ghost.png" 'mac'
    $good = do_backup 'manual'
    put "$DATA_DIR\default-user\chats\a.jsonl" 'new chat'
    Remove-Item -LiteralPath "$DATA_DIR\default-user\characters\._ghost.png" -Force
    $env:EST_ANSWERS = '1'
    same '恢复走完' (ends { cmd_restore }) ''
    same '恢复出旧的聊天' (text "$DATA_DIR\default-user\chats\a.jsonl") 'old chat'
    check '恢复前的数据另存了一份' (names $BACKUP_DIR 'before-*.zip')
    check '不带回 Mac 的附加信息文件' (-not (has "$DATA_DIR\default-user\characters\._ghost.png"))
    check '不留解压的临时文件夹' (-not (has "$EST_HOME\.r"))
    $bytes = [IO.File]::ReadAllBytes($good)
    Get-ChildItem -LiteralPath $BACKUP_DIR | Remove-Item -Force
    [IO.File]::WriteAllBytes($good, $bytes[0..([int]($bytes.Length / 4))])
    put "$DATA_DIR\default-user\chats\a.jsonl" 'current'
    $env:EST_ANSWERS = '1'
    same '没传完的备份不恢复' (ends { cmd_restore }) 'EXIT 1'
    same '现在的数据没动' (text "$DATA_DIR\default-user\chats\a.jsonl") 'current'
    $env:EST_ANSWERS = ''
    fresh
    put "$DATA_DIR\default-user\chats\a.jsonl" 'current'
    put $BACKUP_DIR 'a file where the folder should be'
    put "$work${sep}other${sep}default-user${sep}chats${sep}a.jsonl" 'imported'
    same '备份不了就不导入' (ends { import_data "$work${sep}other" }) 'EXIT 1'
    same '导入没动数据' (text "$DATA_DIR\default-user\chats\a.jsonl") 'current'

    # ------------------------------------------------------ 配置 ---
    fresh
    foreach ($level in 0, 1) {
        put $CONFIG "logging:`n  minLogLevel: $level`nx: 1`n"
        put "$LOG_DIR\st-1.log" 'chat'
        quiet_logs
        same "日志级别 $level 改成 2" (text $CONFIG) "logging:`n  minLogLevel: 2`nx: 1`n"
        check '旧记录删掉' (-not (has "$LOG_DIR\st-1.log"))
    }
    put $CONFIG "  minLogLevel: 3`n"
    put "$LOG_DIR\st-1.log" 'mine'
    quiet_logs
    check '用户自己调过的不动' ((text $CONFIG) -match ': 3' -and (has "$LOG_DIR\st-1.log"))

    # ------------------------------------------------------ 自更新 ---
    fresh
    $bom = New-Object Text.UTF8Encoding $true
    $script:served = $source.Replace("`$EST_VERSION = '$EST_VERSION'", "`$EST_VERSION = '99.0.0'")
    function fetch([string]$dest, [string[]]$urls, [switch]$Quiet) { [IO.File]::WriteAllText($(if ($windows) { $dest } else { $dest.Replace('\', '/') }), $script:served, $bom); $true }
    [IO.File]::WriteAllText("$EST_HOME${sep}easy-st.ps1", $source, $bom)
    self_update 6>$null
    same '换上新的工具箱' (script_version $SELF) '99.0.0'
    $good = $script:served
    [IO.File]::WriteAllText("$EST_HOME${sep}easy-st.ps1", $source, $bom)
    $script:served = $good.Substring(0, $good.IndexOf('function install_node'))
    self_update 6>$null
    same '没下完的不换' (script_version $SELF) $EST_VERSION
    $script:served = $good.Replace("'99.0.0'", "'0.1.0'")
    self_update 6>$null
    same '旧的不换' (script_version $SELF) $EST_VERSION
    check '不留临时文件' (-not (has "$SELF.new"))
    [IO.File]::WriteAllText("$EST_HOME${sep}easy-st.ps1", $good, $bom)
    $SCRIPT_PATH = "$work${sep}downloaded.ps1"
    [IO.File]::WriteAllText($SCRIPT_PATH, $source, $bom)
    install_self
    same '旧的安装命令不会盖掉新的工具箱' (script_version $SELF) '99.0.0'

    # ------------------------------------------------------ 卸载 ---
    fresh
    put "$DATA_DIR\default-user\chats\a.jsonl" 'chat'
    same '没有标记的文件夹不删' "$(ends { cmd_uninstall })$(has $DATA_DIR)" 'EXIT 1True'
    put $MARKER
    $env:EST_ANSWERS = 'y n'
    same '最后答 n 就不删' "$(ends { cmd_uninstall })$(has $DATA_DIR)" 'True'
    if ($windows) {
        put "$LOG_DIR\st-1.log"
        $hold = [IO.File]::Open("$LOG_DIR\st-1.log", 'Open', 'Read', 'None')
        $env:EST_ANSWERS = 'n y'
        [void](ends { cmd_uninstall })
        check '有文件删不掉时，以后还能重装' ((has $EST_HOME) -and -not (foreign_home))
        $hold.Dispose()
        put "$DATA_DIR\default-user\chats\a.jsonl" 'chat'
        $env:EST_ANSWERS = 'y y'
        same '卸载' (ends { cmd_uninstall }) 'EXIT 0'
        check '删干净了' (-not (has $EST_HOME))
        check '备份在桌面' (names $env:EST_DESKTOP '酒馆数据备份-*.zip')
        # 路径里有 & 时，不能把别的文件夹也删了
        put "$work\a & b\deep\x"
        put "$work\b\keep"
        Push-Location -LiteralPath $work
        remove_dir "$work\a & b"
        Pop-Location
        check '名字带 & 的文件夹删得掉' (-not (has "$work\a & b"))
        check '没有误删别的文件夹' (has "$work\b\keep")
    }
    $env:EST_ANSWERS = ''
} finally {
    if ($LOCK_HANDLE) { unlock }
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
if ($script:fails) { Write-Host "$($script:count) 项里有 $($script:fails) 项没通过"; exit 1 }
Write-Host "$($script:count) 项，全部通过"
