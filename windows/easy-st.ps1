#
# Easy SillyTavern · Windows
# 酒馆 SillyTavern 一键安装 / 启动 / 更新 / 备份 / 诊断
#
#   安装：在 PowerShell 里粘贴 README 里的那一行（下载本文件，再用 powershell -File 运行）
#   之后：双击桌面上的「酒馆 SillyTavern」启动，「酒馆工具箱」做更新、备份、诊断。
#
# 不需要管理员权限，所有东西都装在 %LOCALAPPDATA%\SillyTavern-Easy 里：
#   runtime\node   私有的 Node.js（按 CPU 自动选 x64 / arm64）
#   app\           SillyTavern 程序本体（更新时整个替换）
#   data\          聊天记录、角色卡、设置（更新时不动）
#   config.yaml    酒馆配置
#
# 要兼容 Win10 自带的 Windows PowerShell 5.1，别用 PowerShell 7 才有的写法（?? ?: && 之类）。
# 这个文件必须存成「带 BOM 的 UTF-8」，不然 5.1 会按系统的 ANSI 编码读，中文全乱。
# 字符串里变量后面紧跟中文时一定写成 ${var}：PowerShell 会把中文当成变量名的一部分。
# 给 node 之类的外部程序传参数时别带双引号：5.1 不会转义参数里的双引号。

param([string]$Command = '')

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Continue'
# 在 PowerShell 7 的窗口里运行 powershell.exe 时，会继承 7 的模块路径，
# 5.1 就会去加载 7 的模块，Get-FileHash 这类命令直接找不到。把 7 的路径去掉
if ($PSVersionTable.PSEdition -ne 'Core') {
    $paths = @($env:PSModulePath -split ';' | Where-Object { $_ -and $_ -notmatch '\\PowerShell\\' })
    $paths += "$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules"
    $env:PSModulePath = ($paths | Select-Object -Unique) -join ';'
}
# 不关掉进度条的话 Invoke-WebRequest、Expand-Archive 会慢几十倍
$ProgressPreference = 'SilentlyContinue'

$EST_VERSION = '0.5.0'

function env_or([string]$name, [string]$default) {
    $v = [Environment]::GetEnvironmentVariable($name)
    if ($v) { $v } else { $default }
}

$EST_REPO = env_or 'EST_REPO' 'Horace-Maxwell/Easy-SillyTavern'
$EST_BRANCH = env_or 'EST_BRANCH' 'main'
$EST_ISSUES = "https://github.com/$EST_REPO/issues"

# 不放「文档」「桌面」：那两个经常被 OneDrive 同步，node_modules 几万个小文件会把同步卡死
$EST_HOME = [IO.Path]::GetFullPath((env_or 'EST_HOME' (Join-Path $env:LOCALAPPDATA 'SillyTavern-Easy'))).TrimEnd('\')
# 桌面可能被 OneDrive 挪走了，要问系统真正的位置
$EST_DESKTOP = env_or 'EST_DESKTOP' ([Environment]::GetFolderPath('Desktop'))
# 开始菜单。测试时指到临时文件夹，免得动到这台电脑真的开始菜单
$EST_PROGRAMS = env_or 'EST_PROGRAMS' ([Environment]::GetFolderPath('Programs'))
$NODE_DIR = "$EST_HOME\runtime\node"
$APP_DIR = "$EST_HOME\app"
$DATA_DIR = "$EST_HOME\data"
$CONFIG = "$EST_HOME\config.yaml"
$LOG_DIR = "$EST_HOME\logs"
$BACKUP_DIR = "$EST_HOME\backups"
$STATE = "$EST_HOME\state.env"
$SELF = "$EST_HOME\easy-st.ps1"
$MARKER = "$EST_HOME\.easy-sillytavern"
$TMP_ROOT = "$EST_HOME\tmp"
$NODE = "$NODE_DIR\node.exe"
# 直接用 node 跑 npm-cli.js，不经过 npm.cmd：.cmd 遇到中文用户名、空格路径容易出怪问题
$NPM_CLI = "$NODE_DIR\node_modules\npm\bin\npm-cli.js"
$SCRIPT_PATH = $PSCommandPath

$PORT_FIRST = 8000
$PORT_LAST = 8019
# 酒馆运行时会按需下载的分词器，提前放进缓存，免得国内网络第一次用时卡住
$TOKENIZERS = @('deepseek', 'qwen2', 'nemo', 'command-r', 'command-a')

$UTF8 = New-Object Text.UTF8Encoding $false
$UTF8BOM = New-Object Text.UTF8Encoding $true
$INVARIANT = [Globalization.CultureInfo]::InvariantCulture

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}
# node 的输出是 UTF-8，PowerShell 按这个编码去解读外部程序的输出
try { [Console]::OutputEncoding = $UTF8 } catch {}

# 后面各个函数会改这些值；先占位，免得 StrictMode 报「变量没设置」
$WIN_MAJOR = 0; $WIN_BUILD = 0; $WIN_NAME = 'Windows'; $WIN_DISPLAY = ''
$ARCH = 'x64'; $FREE_MB = 0; $NODE_MAJOR = ''
$PROXY_URL = ''; $PROXY_SRC = ''; $PROXY_DEAD = ''; $PROXY_SET = $false
$LOCK_HANDLE = $null; $BACKUP_SKIPPED = 0; $SHORTCUT_FAILED = $false
$REGION = ''; $NPM_REGISTRY = ''; $NPM_FALLBACK = ''
$NODE_MIRRORS = @(); $GH_ROUTES = @()

# Win10 1803 以后系统自带 curl.exe 和 tar.exe；比 Invoke-WebRequest 快得多，也不会自己去用系统代理
$CURL = ''
if (Test-Path -LiteralPath "$env:SystemRoot\System32\curl.exe") {
    $CURL = "$env:SystemRoot\System32\curl.exe"
} else {
    $found = Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $CURL = $found.Path }
}
$TAR = ''
if (Test-Path -LiteralPath "$env:SystemRoot\System32\tar.exe") { $TAR = "$env:SystemRoot\System32\tar.exe" }
# 系统自带的 curl 用 Windows 的证书检查；有些网络查不到证书吊销列表，会把所有 https 都判失败
$CURL_TLS = @()
if ($CURL -and ((& $CURL --help all 2>&1 | Out-String) -match 'ssl-revoke-best-effort')) {
    $CURL_TLS = @('--ssl-revoke-best-effort')
}

# ---------------------------------------------------------------- 输出 ---

$EST_LANG = env_or 'EST_LANG' ''
if (-not $EST_LANG) {
    $EST_LANG = (Get-UICulture).Name
    if ($EST_LANG -notlike 'zh*') { $EST_LANG = (Get-Culture).Name }
}
if ($EST_LANG -like 'zh*') { $EST_LANG = 'zh' } else { $EST_LANG = 'en' }

# t "中文" "English"：按系统语言挑一句
function t([string]$zh, [string]$en = '') {
    if ($EST_LANG -eq 'zh' -or -not $en) { $zh } else { $en }
}

# 只用老控制台字体里也有的符号（√ × !），Win10 的黑色窗口显示不了 ✓ ▶
function step([string]$zh, [string]$en = '') { Write-Host ''; Write-Host ">> $(t $zh $en)" -ForegroundColor Cyan }
function info([string]$zh, [string]$en = '') { Write-Host "  $(t $zh $en)" }
function ok([string]$zh, [string]$en = '') { Write-Host "  √ $(t $zh $en)" -ForegroundColor Green }
function warn([string]$zh, [string]$en = '') { Write-Host "  ! $(t $zh $en)" -ForegroundColor Yellow }
function err([string]$zh, [string]$en = '') { Write-Host "  × $(t $zh $en)" -ForegroundColor Red }

# EST_ANSWERS="1 y" 是给自动测试用的：依次代答，不用真的敲键盘
function has_answers { [bool]$env:EST_ANSWERS }

function read_reply {
    if (has_answers) {
        $parts = $env:EST_ANSWERS.Split(' ', 2)
        if ($parts.Count -gt 1) { $env:EST_ANSWERS = $parts[1] } else { $env:EST_ANSWERS = '' }
        Write-Host $parts[0]
        return $parts[0]
    }
    $s = [Console]::ReadLine()
    if ($null -eq $s) { '' } else { $s.Trim() }
}

function is_interactive {
    if (has_answers) { return $true }
    if ($env:EST_YES -eq '1') { return $false }
    try { -not [Console]::IsInputRedirected } catch { $true }
}

function pause {
    if ((has_answers) -or -not (is_interactive)) { return }
    Write-Host ''
    Write-Host "  $(t '按回车键继续……' 'Press Enter to continue...')" -NoNewline
    [void][Console]::ReadLine()
}

# 第一次安装失败时工具箱还不存在，不能叫用户去开它
function help_lines {
    Write-Host ''
    if (setup_done) {
        Write-Host "  $(t '可以打开「酒馆工具箱」选「诊断」，把生成的报告发给帮你的人。' 'Open the toolbox, choose Diagnose, and send the report to whoever helps you.')"
    } else {
        Write-Host "  $(t '可以再运行一次安装命令，已经装好的部分会跳过。' 'You can run the install command again; finished steps are skipped.')"
        Write-Host "  $(t '还不行的话，把这个窗口截图发给帮你的人，或者发到：' 'If it still fails, send a screenshot of this window to whoever helps you, or post it at:') $EST_ISSUES"
    }
}

function die([string]$zh, [string]$en = '') {
    err $zh $en
    # 半成品只有自己拿着锁的时候才能删，别的窗口可能正在用
    if ($LOCK_HANDLE) { clean_leftovers; unlock }
    help_lines
    pause
    exit 1
}

# ask "问题" "question" 默认值(y/n)：返回 $true 表示「是」。非交互时用默认值。
function ask([string]$zh, [string]$en, [string]$def = 'y') {
    if (-not (is_interactive)) { return ($def -eq 'y') }
    if ($def -eq 'y') { $hint = '[Y/n]' } else { $hint = '[y/N]' }
    Write-Host "  $(t $zh $en) $hint " -NoNewline
    $reply = read_reply
    if ($reply -match '^(y|是|好|要)') { return $true }
    if ($reply -match '^(n|否|不)') { return $false }
    return ($def -eq 'y')
}

# 读一个编号；不是数字就返回 0
function read_number([string]$zh, [string]$en) {
    Write-Host "  $(t $zh $en) " -NoNewline
    $s = read_reply
    $n = 0
    if ($s -and [int]::TryParse($s.Trim(), [ref]$n)) { $n } else { 0 }
}

function set_title([string]$zh, [string]$en) {
    try { $Host.UI.RawUI.WindowTitle = (t $zh $en) } catch {}
}

# 报告和提示里把用户目录换成 ~，免得把用户名发出去。同一个文件夹在运行记录里有好几种写法：
# C:\Users\某某、C:\\Users\\某某、C:/Users/某某，还有 file:///C:/Users/%E6%9F%90%E6%9F%90
function tilde([string]$s) {
    if (-not $env:USERPROFILE) { return $s }
    $p = $env:USERPROFILE.TrimEnd('\')
    $url = (@($p.Split('\') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/').Replace('%3A', ':')
    foreach ($way in @($p.Replace('\', '\\'), $p, $p.Replace('\', '/'), $url)) { $s = $s -replace [regex]::Escape($way), '~' }
    $s
}

# 运行记录和诊断报告里的每一行都过一遍：去掉代理和网址里的账号密码、像密钥的东西。
# 酒馆自己会把代理地址原样写进运行记录，AI 服务商报错时也常把密钥的一部分写回来
$REDACT = @(
    @('//[^/\s]*@', '//***@'),
    @('(sk|pk|rk|gsk|xai|hf|nvapi|pplx)[-_][A-Za-z0-9_*-]{12,}', '***'),
    @('AIza[A-Za-z0-9_-]{20,}', '***'),
    @('(bearer)\s+[^\s"]+', '$1 ***'),
    @('([?&][a-z_-]*(?:key|token|secret|password)=)[^&\s"]*', '$1***')
)
function redact([string]$s) {
    foreach ($rule in $REDACT) { $s = $s -replace $rule[0], $rule[1] }
    $s
}

# 运行记录里可能夹着内容的行去掉：图片描述、AI 服务商退回来的原文。留下查问题要用的错误码和调用位置
function scrub_log([string[]]$lines) {
    foreach ($l in $lines) {
        if ($l -match 'caption') { continue }
        $useful = $l -match '^\s+at ' -or $l -match '^\s+(code|errno|syscall|address|port|hostname|host|status|statusText|type|name|path|requireStack):'
        if (-not $useful -and ($l -match '^\s+[''"`]' -or $l -match '^\s+[A-Za-z_$][A-Za-z0-9_$]*:')) { continue }
        if ($l.Length -gt 300) { $l.Substring(0, 300) + ' ...' } else { $l }
    }
}

function stamp { Get-Date -Format 'yyyyMMdd-HHmmss' }

# --------------------------------------------------------------- 文件 ---

function ensure_dir([string]$p) { [void][IO.Directory]::CreateDirectory($p) }

function new_tmp {
    $d = "$TMP_ROOT\" + [guid]::NewGuid().ToString('N').Substring(0, 8)
    ensure_dir $d
    $d
}

# 删文件夹。node_modules 里路径很深，PowerShell 5.1 的 Remove-Item 经常删不干净，
# 所以优先用我们自己的 node 删；要删的正好包含 node 本身时用 rd
function remove_dir([string]$p) {
    if (-not (Test-Path -LiteralPath $p)) { return }
    $p = [IO.Path]::GetFullPath($p).TrimEnd('\')
    if ((Test-Path -LiteralPath $NODE) -and -not $NODE_DIR.StartsWith($p, [StringComparison]::OrdinalIgnoreCase)) {
        & $NODE -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true,maxRetries:5})" $p 2>&1 | Out-Null
    }
    # 路径必须带引号：里面有 & 的话，cmd 会当成两条命令，删到别的文件夹去
    if (Test-Path -LiteralPath $p) { cmd.exe /d /s /c "rd /s /q `"$p`"" 2>&1 | Out-Null }
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue }
}

# 改文件夹名字。杀毒软件刚扫完新文件时会短暂占着，多试几次
function move_dir([string]$from, [string]$to) {
    for ($i = 0; $i -lt 20; $i++) {
        try { [IO.Directory]::Move($from, $to); return $true } catch { Start-Sleep -Milliseconds 500 }
    }
    $false
}

# 用旁边写好的新文件换掉旧文件。杀毒软件、备份软件常常把刚写好的文件占住一小会儿，所以多试几次
function replace_file([string]$new, [string]$dest) {
    for ($i = 0; $i -lt 10; $i++) {
        try {
            if (Test-Path -LiteralPath $dest) { [IO.File]::Replace($new, $dest, [NullString]::Value) } else { [IO.File]::Move($new, $dest) }
            return $true
        } catch { Start-Sleep -Milliseconds 200 }
    }
    $false
}

# 合并复制，原文件不动；中文文件名、长路径都没问题。返回值 8 以上才是出错
function copy_dir([string]$from, [string]$to) {
    & robocopy.exe $from $to /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    $LASTEXITCODE -lt 8
}

function size_text([string]$f) {
    '{0:N1} MB' -f ((Get-Item -LiteralPath $f).Length / 1MB)
}

# 只留最新的几个
# prune 文件夹 名字 留几份 [天数]：给了天数的话，比这更新的一份都不删
function prune([string]$dir, [string]$filter, [int]$keep, [int]$days = 0) {
    $limit = (Get-Date).AddDays(-$days)
    Get-ChildItem -LiteralPath $dir -Filter $filter -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -Skip $keep | Where-Object { $days -eq 0 -or $_.LastWriteTime -lt $limit } |
        Remove-Item -Force -ErrorAction SilentlyContinue
}

function open_folder([string]$p) { Start-Process explorer.exe -ArgumentList "`"$p`"" }

# --------------------------------------------------------------- 状态 ---

function state_get([string]$key) {
    $v = ''
    if (Test-Path -LiteralPath $STATE) {
        foreach ($line in [IO.File]::ReadAllLines($STATE)) {
            if ($line.StartsWith("$key=")) { $v = $line.Substring($key.Length + 1) }
        }
    }
    $v
}

function state_set([string]$key, [string]$value) {
    ensure_dir $EST_HOME
    $lines = @()
    # 读不出来（杀毒软件正占着）就先不记，不能把记着的别的设置弄丢
    if (Test-Path -LiteralPath $STATE) {
        $old = $null
        for ($i = 0; $i -lt 10 -and $null -eq $old; $i++) {
            try { $old = [IO.File]::ReadAllLines($STATE) } catch { Start-Sleep -Milliseconds 200 }
        }
        if ($null -eq $old) { return }
        $lines = @($old | Where-Object { -not $_.StartsWith("$key=") })
    }
    $lines += "$key=$value"
    # 先写在旁边再换上：写到一半断电的话，记着的设置不会变成空文件。
    # 换不上就直接写；还不行也只是这次没记住，不能让酒馆因此打不开
    try { [IO.File]::WriteAllLines("$STATE.new", [string[]]$lines, $UTF8) } catch { return }
    if (-not (replace_file "$STATE.new" $STATE)) {
        try { [IO.File]::WriteAllLines($STATE, [string[]]$lines, $UTF8) } catch {}
    }
}

function is_installed { (Test-Path -LiteralPath $NODE) -and (Test-Path -LiteralPath "$APP_DIR\server.js") -and (Test-Path -LiteralPath $CONFIG) }

# 安装走完了最后一步。v0.1.0 不记 SETUP，看它写过的 SHORTCUTS
function setup_done { (is_installed) -and (((state_get 'SETUP') -eq 'done') -or [bool](state_get 'SHORTCUTS')) }

function st_version([string]$dir = $APP_DIR) {
    try { [string]([IO.File]::ReadAllText("$dir\package.json") | ConvertFrom-Json).version } catch { '' }
}

function node_version {
    if (Test-Path -LiteralPath $NODE) {
        try {
            $v = & $NODE -v 2>$null
            if ($LASTEXITCODE -eq 0) { return [string]$v }
        } catch {}
    }
    ''
}

# 能用的 Node.js 的版本，大版本要对得上。npm 的文件被杀毒软件删过也算不能用，要重新下载
function node_usable {
    $v = node_version
    if ($v -match "^v$NODE_MAJOR\." -and (Test-Path -LiteralPath $NPM_CLI)) { $v } else { '' }
}

# 版本号 a 比 b 新。写得不像版本号的（下坏了的文件）一律算不新
function newer([string]$a, [string]$b) {
    $x = [version]'0.0'
    $y = [version]'0.0'
    [version]::TryParse($a.TrimStart('v'), [ref]$x) -and [version]::TryParse($b.TrimStart('v'), [ref]$y) -and ($x -gt $y)
}

# -------------------------------------------------------- 系统检测 ---

function regval([string]$path, [string]$name) {
    try { (Get-ItemProperty -LiteralPath $path -Name $name -ErrorAction Stop).$name } catch { $null }
}

function detect_free {
    try {
        $drive = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot("$EST_HOME\"))
        $script:FREE_MB = [int]($drive.AvailableFreeSpace / 1MB)
    } catch {
        $script:FREE_MB = 999999
    }
}

function detect_system {
    $cv = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    # 别用 [Environment]::OSVersion：程序没声明兼容 Win10 时它会谎报 6.2
    $script:WIN_MAJOR = [int](regval $cv 'CurrentMajorVersionNumber')
    $script:WIN_BUILD = [int](regval $cv 'CurrentBuild')
    $script:WIN_DISPLAY = [string](regval $cv 'DisplayVersion')
    if (-not $WIN_DISPLAY) { $script:WIN_DISPLAY = [string](regval $cv 'ReleaseId') }
    if ($WIN_MAJOR -ge 10) {
        # Win11 的注册表里 ProductName 还写着 Windows 10，只能看版本号
        if ($WIN_BUILD -ge 22000) { $script:WIN_NAME = 'Windows 11' } else { $script:WIN_NAME = 'Windows 10' }
    } else {
        $script:WIN_NAME = [string](regval $cv 'ProductName')
    }

    # 看系统真正的 CPU，而不是当前 PowerShell 的：ARM 电脑上 x64 模拟运行时环境变量会说 AMD64
    $cpu = [string](regval 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment' 'PROCESSOR_ARCHITECTURE')
    if (-not $cpu) { $cpu = $env:PROCESSOR_ARCHITECTURE }
    switch ($cpu) {
        'ARM64' { $script:ARCH = 'arm64' }
        'x86' { $script:ARCH = 'x86' }
        default { $script:ARCH = 'x64' }
    }

    detect_free

    # Node.js 24 最低要 Win10；32 位系统 Node 23 以后就没有了，只能用 22
    if ($WIN_MAJOR -ge 10) {
        if ($ARCH -eq 'x86') { $script:NODE_MAJOR = '22' } else { $script:NODE_MAJOR = '24' }
    } else {
        $script:NODE_MAJOR = ''
    }
}

# ---------------------------------------------------------- 代理检测 ---

function tcp_open([string]$hostname, [int]$port) {
    $c = New-Object Net.Sockets.TcpClient
    try {
        $ar = $c.BeginConnect($hostname, $port, $null, $null)
        if ($ar.AsyncWaitHandle.WaitOne(2000) -and $c.Connected) { $c.EndConnect($ar); return $true }
        return $false
    } catch {
        return $false
    } finally {
        $c.Close()
    }
}

# 读「设置 → 网络 → 代理」（Clash、v2rayN 等开了「系统代理」就会写在这里）。
# 命令行里的程序默认不走系统代理，这里把它找出来，并确认代理软件真的开着。
function detect_proxy {
    # 上一次是我们自己设进环境变量的话先清掉，重新看：工具箱开着的时候，代理软件可能已经关了
    if ($PROXY_SET) { clear_proxy }
    $script:PROXY_URL = ''
    $script:PROXY_SRC = ''
    $script:PROXY_DEAD = ''
    # curl 认没写 http:// 的地址，酒馆和 npm 不认，所以环境变量里的也要补上
    foreach ($name in @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY')) {
        $v = [Environment]::GetEnvironmentVariable($name)
        if ($v -and $v -notmatch '://') { [Environment]::SetEnvironmentVariable($name, "http://$v") }
    }
    # Windows 的环境变量不分大小写，https_proxy 和 HTTPS_PROXY 是同一个
    foreach ($v in @($env:HTTPS_PROXY, $env:ALL_PROXY)) {
        if (-not $v) { continue }
        $script:PROXY_URL = $v
        $script:PROXY_SRC = 'env'
        return
    }
    if ((state_get 'PROXY') -eq 'off') { return }

    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
    if ((regval $key 'ProxyEnable') -ne 1) { return }
    $server = [string](regval $key 'ProxyServer')
    if (-not $server) { return }

    # 可能是 127.0.0.1:7890，也可能是 http=127.0.0.1:7890;https=…;socks=…
    $kind = 'http'
    $addr = ''
    if ($server.Contains('=')) {
        $map = @{}
        foreach ($part in $server.Split(';')) {
            $kv = $part.Split('=', 2)
            if ($kv.Count -eq 2) { $map[$kv[0].Trim().ToLower()] = $kv[1].Trim() }
        }
        if ($map['https']) { $addr = $map['https'] }
        elseif ($map['http']) { $addr = $map['http'] }
        elseif ($map['socks']) { $addr = $map['socks']; $kind = 'socks5' }
    } else {
        $addr = $server.Split(';')[0].Trim()
    }
    $addr = ($addr -replace '^[A-Za-z0-9]+://', '').TrimEnd('/')
    if ($addr -notmatch '^(.+):(\d+)$') { return }
    $h = $Matches[1]
    $p = [int]$Matches[2]
    # 代理软件关了但系统代理没清掉时，所有连接都会失败，这种情况当作没有代理
    if (-not (tcp_open $h $p)) {
        $script:PROXY_DEAD = "${kind}://$addr"
        return
    }
    $script:PROXY_URL = "${kind}://$addr"
    $script:PROXY_SRC = 'system'
}

# 代理地址里可能带账号密码，屏幕和诊断报告上都不显示
function safe_url([string]$u) { $u -replace '^([A-Za-z0-9+.-]+://)?.*@', '$1***@' }

function clear_proxy {
    foreach ($v in @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY')) { [Environment]::SetEnvironmentVariable($v, $null) }
    try { [Net.WebRequest]::DefaultWebProxy = [Net.WebRequest]::GetSystemWebProxy() } catch {}
    $script:PROXY_SET = $false
}

function apply_proxy {
    if ($PROXY_URL -and $PROXY_SRC -eq 'system') {
        $env:HTTP_PROXY = $PROXY_URL
        $env:HTTPS_PROXY = $PROXY_URL
        $env:ALL_PROXY = $PROXY_URL
        $env:NO_PROXY = 'localhost,127.0.0.1,::1'
        $script:PROXY_SET = $true
    }
    # 没有 curl.exe 时用 Invoke-WebRequest，它默认走系统代理；系统代理是死的就得让它直连
    try {
        if ($PROXY_URL -like 'http://*') {
            [Net.WebRequest]::DefaultWebProxy = New-Object Net.WebProxy $PROXY_URL
        } elseif ($PROXY_DEAD) {
            [Net.WebRequest]::DefaultWebProxy = $null
        }
    } catch {}
}

# ---------------------------------------------------------- 网络选源 ---

# 并行探测一组地址，返回 @{ 地址 = '状态码 秒数' }，连不上是 '000 0'
function probe_all([string[]]$urls) {
    $res = @{}
    if ($CURL) {
        $jobs = @()
        foreach ($u in $urls) {
            $psi = New-Object Diagnostics.ProcessStartInfo
            $psi.FileName = $CURL
            $psi.Arguments = '-s -o NUL -r 0-0 --connect-timeout 5 --max-time 8 ' + ($CURL_TLS -join ' ') +
                ' -w "%{http_code} %{time_total}" "' + $u + '"'
            $psi.UseShellExecute = $false
            $psi.RedirectStandardOutput = $true
            $psi.CreateNoWindow = $true
            $jobs += , @($u, [Diagnostics.Process]::Start($psi))
        }
        foreach ($j in $jobs) {
            $out = $j[1].StandardOutput.ReadToEnd()
            $j[1].WaitForExit()
            if ($out -match '^\d{3} [\d.]+') { $res[$j[0]] = $Matches[0] } else { $res[$j[0]] = '000 0' }
        }
    } else {
        foreach ($u in $urls) {
            $sw = [Diagnostics.Stopwatch]::StartNew()
            $code = 0
            try {
                $code = [int](Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop).StatusCode
            } catch {
                try { $code = [int]$_.Exception.Response.StatusCode } catch {}
            }
            $res[$u] = '{0:000} {1}' -f $code, $sw.Elapsed.TotalSeconds.ToString('0.000', $INVARIANT)
        }
    }
    $res
}

# 打印最快能连上的那个地址；都连不上就返回空
function pick_fastest([string[]]$urls) {
    $r = probe_all $urls
    $best = ''
    $bestT = [double]::MaxValue
    foreach ($u in $urls) {
        $parts = $r[$u].Split(' ')
        if ($parts[0] -match '^[23]') {
            $tm = [double]::Parse($parts[1], $INVARIANT)
            if ($tm -lt $bestT) { $best = $u; $bestT = $tm }
        }
    }
    $best
}

function choose_sources {
    step '检测网络，挑最快的下载源' 'Checking the network and picking the fastest mirrors'
    detect_proxy
    if ($PROXY_URL) {
        $shown = safe_url $PROXY_URL
        ok "发现代理 ${shown}，下载会走代理" "Using proxy $shown"
    } elseif ($PROXY_DEAD) {
        $shown = safe_url $PROXY_DEAD
        warn "系统代理设置成了 ${shown}，但它没在运行，先不走代理" "System proxy $shown is set but not running; ignoring it"
    }
    apply_proxy

    $npmOfficial = 'https://registry.npmjs.org'
    $npmCn = 'https://registry.npmmirror.com'
    $winner = pick_fastest @("$npmOfficial/sillytavern/latest", "$npmCn/sillytavern/latest")
    if (-not $winner -and $PROXY_URL) {
        # 代理软件开着但线路断了（比如节点过期）：国内镜像不走代理也连得上
        warn '走代理连不上，改成不走代理再试一次' 'Nothing answers through the proxy; trying again without it'
        clear_proxy
        try { [Net.WebRequest]::DefaultWebProxy = $null } catch {}
        $winner = pick_fastest @("$npmOfficial/sillytavern/latest", "$npmCn/sillytavern/latest")
        if (-not $winner) {
            $shown = safe_url $PROXY_URL
            die "连不上网络，走不走代理都不行。请检查网络和代理软件（${shown}）后重试。" "No network, with or without the proxy ($shown). Check your connection and your proxy app, then try again."
        }
    }
    if ($winner.StartsWith($npmOfficial)) {
        $script:NPM_REGISTRY = $npmOfficial; $script:NPM_FALLBACK = $npmCn; $script:REGION = 'global'
    } elseif ($winner.StartsWith($npmCn)) {
        $script:NPM_REGISTRY = $npmCn; $script:NPM_FALLBACK = $npmOfficial; $script:REGION = 'cn'
    } else {
        die '连不上网络（npm 官方源和国内镜像都打不开）。请检查网络后重试。' 'No network: neither npmjs.org nor npmmirror.com is reachable.'
    }

    $nodeOfficial = 'https://nodejs.org/dist'
    $nodeCn = 'https://cdn.npmmirror.com/binaries/node'
    # GitHub 上的小文件：国内优先走 jsDelivr
    if ($REGION -eq 'cn') {
        $script:NODE_MIRRORS = @($nodeCn, $nodeOfficial)
        $script:GH_ROUTES = @('jsd-fastly', 'jsd', 'raw')
        ok '使用国内镜像（npmmirror）' 'Using China mirrors (npmmirror)'
    } else {
        $script:NODE_MIRRORS = @($nodeOfficial, $nodeCn)
        $script:GH_ROUTES = @('raw', 'jsd', 'jsd-fastly')
        ok '使用官方源' 'Using official sources'
    }
    state_set 'REGION' $REGION
}

# gh_urls 仓库 版本 文件路径：按 GH_ROUTES 的顺序列出这个文件的几个下载地址
function gh_urls([string]$repo, [string]$ref, [string]$path) {
    foreach ($r in $GH_ROUTES) {
        switch ($r) {
            'raw' { "https://raw.githubusercontent.com/$repo/$ref/$path" }
            'jsd' { "https://cdn.jsdelivr.net/gh/$repo@$ref/$path" }
            'jsd-fastly' { "https://fastly.jsdelivr.net/gh/$repo@$ref/$path" }
        }
    }
}

function download([string]$url, [string]$out, [bool]$quiet) {
    if ($CURL) {
        if ($quiet) {
            & $CURL -fsSL --proto '=https' --connect-timeout 8 --max-time 60 --speed-time 15 --speed-limit 100 @CURL_TLS -o $out $url 2>$null
        } else {
            # 30 秒内几乎没数据就放弃：国内网络常见「连上了但不给数据」，不设这个会一直卡着
            & $CURL -fL --proto '=https' --connect-timeout 10 --retry 2 --retry-delay 2 --speed-time 30 --speed-limit 1000 --progress-bar @CURL_TLS -o $out $url
        }
        return ($LASTEXITCODE -eq 0)
    }
    if ($quiet) { $limit = 60 } else { $limit = 1800 }
    try {
        Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing -TimeoutSec $limit -ErrorAction Stop
        return $true
    } catch {
        return $false
    }
}

# fetch 目标文件 地址列表 [-Quiet]：依次尝试，成功一个就停。-Quiet 用于小文件，不显示进度
function fetch([string]$dest, [string[]]$urls, [switch]$Quiet) {
    $part = "$dest.part"
    foreach ($u in $urls) {
        if (-not $u) { continue }
        Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
        if (download $u $part $Quiet.IsPresent) {
            Move-Item -LiteralPath $part -Destination $dest -Force
            return $true
        }
        if (-not $Quiet) { warn "这个地址下载失败，换一个：$u" "Download failed, trying next: $u" }
    }
    Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
    $false
}

# --------------------------------------------------------- 安装 Node ---

# 解 zip。PowerShell 5.1 底下的 .NET 不认 260 个字符以上的路径，所以解压的地方要尽量短；
# 不行再用 tar.exe，但它只认系统 ANSI 编码的路径（英文系统上的中文用户名会变成 ??），
# 所以让它在 zip 所在的文件夹里用相对路径干活
function unzip([string]$zip, [string]$dest) {
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest)
        return $true
    } catch {
        remove_dir $dest
    }
    if (-not $TAR) { return $false }
    $dir = Split-Path -Parent $zip
    $rel = $dest
    if ($dest.StartsWith("$dir\", [StringComparison]::OrdinalIgnoreCase)) { $rel = $dest.Substring($dir.Length + 1) }
    ensure_dir $dest
    Push-Location -LiteralPath $dir
    try {
        & $TAR -xf (Split-Path -Leaf $zip) -C $rel 2>&1 | Out-Null
        $LASTEXITCODE -eq 0
    } finally {
        Pop-Location
    }
}

# keep_node 中文 英文：装不了新的 Node.js。手上那份还能用就接着用，不能用才停下来
function keep_node([string]$zh, [string]$en) {
    $v = node_usable
    if (-not $v) { die $zh $en }
    warn "Node.js 这次没更新成，先用现在的 $v" "Could not update Node.js this time; keeping $v"
}

function install_node {
    step '准备 Node.js（酒馆的运行环境）' 'Setting up Node.js'
    $tmp = new_tmp
    $ver = ''
    foreach ($base in $NODE_MIRRORS) {
        # index.json 一行一个版本，从新到旧排；挑这个大版本里第一个有 Windows zip 的
        if (fetch "$tmp\index.json" @("$base/index.json") -Quiet) {
            foreach ($line in [IO.File]::ReadAllLines("$tmp\index.json")) {
                if ($line -match "`"version`":`"(v$NODE_MAJOR\.[0-9.]+)`"" -and $line.Contains("`"win-$ARCH-zip`"")) {
                    $ver = $Matches[1]
                    break
                }
            }
            if ($ver) { break }
        }
    }
    if (-not $ver) { keep_node '查不到 Node.js 的版本列表，网络可能不稳定，请稍后重试。' 'Could not get the Node.js version list.'; return }
    # 同一个大版本里也要跟着更新：Node.js 的安全修复都在小版本里
    $cur = node_usable
    if ($cur -and -not (newer $ver $cur)) {
        ok "已经有 Node.js ${cur}，跳过" "Node.js $cur already installed"
        return
    }

    $file = "node-$ver-win-$ARCH.zip"
    info "下载 Node.js ${ver}（${ARCH}，约 35 MB）" "Downloading Node.js $ver ($ARCH, ~35 MB)"
    $got = $false
    $bad = $false
    foreach ($base in $NODE_MIRRORS) {
        if (-not ((fetch "$tmp\$file" @("$base/$ver/$file")) -and (fetch "$tmp\SHASUMS256.txt" @("$base/$ver/SHASUMS256.txt") -Quiet))) { continue }
        $want = ''
        foreach ($line in [IO.File]::ReadAllLines("$tmp\SHASUMS256.txt")) {
            $f = $line.Trim() -split '\s+'
            if ($f.Count -ge 2 -and $f[1] -eq $file) { $want = $f[0].ToLower() }
        }
        $have = file_hash "$tmp\$file" ([Security.Cryptography.SHA256]::Create())
        $have = (($have | ForEach-Object { $_.ToString('x2') }) -join '')
        if ($want -and $want -eq $have) { $got = $true; break }
        # 校验不通过也换下一个源：可能只是这个源的文件坏了
        $bad = $true
        warn '校验不通过，换一个下载源' 'Checksum mismatch, trying another mirror'
    }
    if (-not $got) {
        if ($bad) { keep_node 'Node.js 安装包校验不通过（文件可能下坏了），请重试。' 'Node.js checksum mismatch.' }
        else { keep_node 'Node.js 下载失败，请检查网络后重试。' 'Node.js download failed.' }
        return
    }

    # zip 里是一层 node-v…-win-x64 文件夹，解到 runtime\x 后把这一层挪成 runtime\node（路径越短越好）。
    # 先在旁边解开、跑一下，确认能用再换掉旧的
    ensure_dir "$EST_HOME\runtime"
    $stage = "$EST_HOME\runtime\x"
    remove_dir $stage
    remove_dir "$NODE_DIR.new"
    $inner = @()
    if (unzip "$tmp\$file" $stage) { $inner = @(Get-ChildItem -LiteralPath $stage -Directory) }
    if ($inner.Count -ne 1 -or -not (move_dir $inner[0].FullName "$NODE_DIR.new")) {
        remove_dir $stage
        keep_node 'Node.js 解压失败，硬盘可能满了。' 'Failed to unpack Node.js; the disk may be full.'
        return
    }
    remove_dir $stage
    $runs = $false
    try { & "$NODE_DIR.new\node.exe" -v 2>$null | Out-Null; $runs = $LASTEXITCODE -eq 0 } catch {}
    if (-not $runs) {
        remove_dir "$NODE_DIR.new"
        keep_node 'Node.js 装好了但运行不了，可能被杀毒软件拦住了。' 'Node.js was installed but does not run; antivirus software may be blocking it.'
        return
    }
    remove_dir "$NODE_DIR.old"
    if ((Test-Path -LiteralPath $NODE_DIR) -and -not (move_dir $NODE_DIR "$NODE_DIR.old")) {
        remove_dir "$NODE_DIR.new"
        keep_node '旧的 Node.js 换不掉，可能酒馆还开着。请关掉所有酒馆窗口后重试。' 'Could not replace Node.js; close SillyTavern and try again.'
        return
    }
    if (-not (move_dir "$NODE_DIR.new" $NODE_DIR)) {
        if (Test-Path -LiteralPath "$NODE_DIR.old") { [void](move_dir "$NODE_DIR.old" $NODE_DIR) }
        keep_node 'Node.js 放不进安装文件夹。' 'Could not put Node.js in place.'
        return
    }
    remove_dir "$NODE_DIR.old"
    remove_dir $tmp
    $v = node_version
    ok "Node.js $v 安装完成" "Node.js $v installed"
}

# ------------------------------------------------------ 安装 SillyTavern ---

# 只用我们自己的 npm 配置和缓存，避开用户 .npmrc 里可能的怪设置
function npm_env {
    ensure_dir "$EST_HOME\runtime"
    [IO.File]::WriteAllText("$EST_HOME\runtime\npmrc", "registry=$NPM_REGISTRY`nfund=false`naudit=false`nupdate-notifier=false`nfetch-timeout=60000`n", $UTF8)
    $env:NPM_CONFIG_USERCONFIG = "$EST_HOME\runtime\npmrc"
    $env:NPM_CONFIG_CACHE = "$EST_HOME\runtime\npm-cache"
    if (-not $env:Path.StartsWith("$NODE_DIR;")) { $env:Path = "$NODE_DIR;$env:Path" }
}

# 从 npm 的回应里挑最新的、这台电脑的 Node.js 跑得动的正式版。
# 旧系统只能用旧 Node.js，酒馆哪天提高了要求，这些电脑要留在还能跑的版本上，不能装坏。
# JS 放在文件里跑：5.1 给外部程序传带双引号的参数会出错
$ST_PICK = @'
const j = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const have = +process.versions.node.split('.')[0];
const need = v => +(((v.engines && v.engines.node) || '').match(/\d+/) || [0])[0];
const num = v => v.version.split('.').map(Number);
const best = (j.versions ? Object.values(j.versions) : [j])
    .filter(v => !v.version.includes('-') && need(v) <= have)
    .sort((a, b) => num(b)[0] - num(a)[0] || num(b)[1] - num(a)[1] || num(b)[2] - num(a)[2])[0];
if (!best) process.exit(1);
console.log(best.version, best.dist.tarball, best.dist.integrity);
'@

# 返回 @{ Version; Url; Sri }。先看 latest，不合适再翻全部版本；都查不到返回 $null
function st_latest_meta {
    $tmp = new_tmp
    try {
        [IO.File]::WriteAllText("$tmp\pick.js", $ST_PICK, $UTF8)
        foreach ($reg in @($NPM_REGISTRY, $NPM_FALLBACK)) {
            foreach ($doc in @('sillytavern/latest', 'sillytavern')) {
                if (fetch "$tmp\meta.json" @("$reg/$doc") -Quiet) {
                    $line = & $NODE "$tmp\pick.js" "$tmp\meta.json" 2>$null
                    if ($LASTEXITCODE -eq 0 -and $line) {
                        $f = ([string]$line).Trim() -split ' '
                        if ($f.Count -eq 3) { return @{ Version = $f[0]; Url = $f[1]; Sri = $f[2] } }
                    }
                }
            }
        }
        $null
    } finally {
        remove_dir $tmp
    }
}

# 算文件的哈希，返回字节。不用 Get-FileHash：它在模块里，模块路径一乱就没了
function file_hash([string]$file, $algorithm) {
    $s = [IO.File]::OpenRead($file)
    try { , $algorithm.ComputeHash($s) } finally { $s.Dispose() }
}

# npm 的 integrity：「算法-base64」
function verify_integrity([string]$file, [string]$sri) {
    $i = $sri.IndexOf('-')
    if ($i -lt 1) { return $false }
    switch ($sri.Substring(0, $i)) {
        'sha512' { $h = [Security.Cryptography.SHA512]::Create() }
        'sha384' { $h = [Security.Cryptography.SHA384]::Create() }
        'sha256' { $h = [Security.Cryptography.SHA256]::Create() }
        default { return $false }
    }
    [Convert]::ToBase64String((file_hash $file $h)) -ceq $sri.Substring($i + 1)
}

# 解 .tar.gz。优先用 npm 自带的 tar 库：中文路径、长路径都没问题；不行再用系统的 tar.exe
function extract_tgz([string]$file, [string]$dest, [int]$strip) {
    ensure_dir $dest
    $lib = "$NODE_DIR\node_modules\npm\node_modules\tar"
    if ((Test-Path -LiteralPath $NODE) -and (Test-Path -LiteralPath $lib)) {
        & $NODE -e "require(process.argv[1]).x({file:process.argv[2],cwd:process.argv[3],strip:+process.argv[4],sync:true})" $lib $file $dest $strip 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) { return $true }
    }
    if ($TAR) {
        & $TAR -xzf $file -C $dest --strip-components $strip 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    }
    $false
}

# 程序文件还全不全（粗查）：杀毒软件删过文件、硬盘满时更新到一半，都会缺东西
function app_healthy {
    if (-not (Test-Path -LiteralPath "$APP_DIR\node_modules\express\package.json")) { return $false }
    Test-Path -LiteralPath "$APP_DIR\server.js"
}

# 同一时间只让一个安装 / 更新动程序文件：命令粘贴了两次、开了两个工具箱都更新，会互相踩坏。
# 锁是一个一直开着、不让别人打开的文件。窗口被强行关掉、断电时系统会自己放开，不会留下解不开的锁
function open_alone([string]$file) {
    New-Object IO.FileStream($file, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 8, [IO.FileOptions]::DeleteOnClose)
}

# 别的窗口正拿着这个文件
function held_elsewhere([string]$file) {
    if (-not (Test-Path -LiteralPath $file)) { return $false }
    try { (open_alone $file).Dispose(); $false } catch { $true }
}

# 0.4.0 以前的锁只是写着进程号的文件，没有一直占着。旧工具箱更新时先换上新的工具箱、再花几分钟装酒馆，
# 这时点了启动图标，跑的就是新代码，要认得旧的锁
function old_lock_alive {
    try { $text = [IO.File]::ReadAllText("$EST_HOME\.lock").Trim() } catch { return $false }
    if ($text -notmatch '^\d{1,9}$' -or [int]$text -eq $PID) { return $false }
    $p = Get-Process -Id ([int]$text) -ErrorAction SilentlyContinue
    [bool]($p -and $p.ProcessName -match '^(powershell|pwsh)$')
}
function lock_taken { (-not $LOCK_HANDLE) -and ((old_lock_alive) -or (held_elsewhere "$EST_HOME\.lock")) }

function lock {
    if ($LOCK_HANDLE) { return }
    ensure_dir $EST_HOME
    if (-not (old_lock_alive)) { try { $script:LOCK_HANDLE = open_alone "$EST_HOME\.lock" } catch {} }
    if (-not $LOCK_HANDLE) {
        if (-not (Test-Path -LiteralPath "$EST_HOME\.lock")) {
            die "写不进 ${EST_HOME}，可能是硬盘满了，或者被杀毒软件拦住了。" "Cannot write to $EST_HOME; the disk may be full, or antivirus software is blocking it."
        }
        err '另一个窗口正在安装或更新，等它跑完就行，这个窗口可以关掉。' 'Another window is already installing or updating. Let it finish; you can close this one.'
        pause
        exit 1
    }
    # 上次装到一半被关掉的话，半成品能占好几百 MB
    clean_leftovers
}

function unlock {
    if ($LOCK_HANDLE) { $LOCK_HANDLE.Dispose(); $script:LOCK_HANDLE = $null }
}

function clean_leftovers {
    foreach ($d in @("$APP_DIR.new", "$NODE_DIR.new", "$EST_HOME\runtime\x", "$EST_HOME\runtime\npm-cache", "$EST_HOME\.r", $TMP_ROOT)) { remove_dir $d }
    Get-ChildItem -LiteralPath $BACKUP_DIR -Filter '*.part' -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath "$SELF.new" -Force -ErrorAction SilentlyContinue
}

# 酒馆里有两样东西是用户装的，却放在程序文件夹里：点「Install for all users」装的扩展，和服务器插件。
# keep_addons 旧程序 新程序：把旧程序里有、新程序里没有的带过去。更新会换掉整个程序文件夹，不带就没了
$ADDON_DIRS = @('public\scripts\extensions\third-party', 'plugins')
function keep_addons([string]$from, [string]$to) {
    foreach ($dir in $ADDON_DIRS) {
        if (-not (Test-Path -LiteralPath "$from\$dir")) { continue }
        ensure_dir "$to\$dir"
        foreach ($item in @(Get-ChildItem -LiteralPath "$from\$dir")) {
            $dest = "$to\$dir\$($item.Name)"
            if ($item.Name.StartsWith('.') -or (Test-Path -LiteralPath $dest)) { continue }
            if ($item.PSIsContainer) {
                # 先复制成临时名字再改名，复制到一半断了不会留下半个扩展
                $part = "$to\$dir\.$($item.Name).part"
                remove_dir $part
                if (-not (copy_dir $item.FullName $part) -or -not (move_dir $part $dest)) { return $false }
                info "保留你装的扩展：$($item.Name)" "Kept your extension: $($item.Name)"
            } else {
                try { Copy-Item -LiteralPath $item.FullName -Destination $dest -ErrorAction Stop } catch { return $false }
            }
        }
    }
    $true
}

# 0.4.0 以前的工具箱更新时不会带上这些扩展。ADDONS 记着「哪个版本的扩展已经带齐了」：
# 和现在的版本对不上，说明上次换版本的是旧工具箱，就从上一个版本里捡回来
function rescue_addons {
    $ver = st_version
    if (-not $ver -or (state_get 'ADDONS') -eq $ver) { return }
    if ((Test-Path -LiteralPath "$APP_DIR.prev") -and -not (keep_addons "$APP_DIR.prev" $APP_DIR)) { return }
    state_set 'ADDONS' $ver
}

# 换上新程序的那一刻被打断（断电、强行关机）过的话，把旧程序放回原位再说
function restore_app {
    if (-not (Test-Path -LiteralPath $NODE_DIR) -and (Test-Path -LiteralPath "$NODE_DIR.old\node.exe")) { [void](move_dir "$NODE_DIR.old" $NODE_DIR) }
    if (Test-Path -LiteralPath $APP_DIR) {
        # 退回上一个版本时断在最后一步：换下来的那份还没改回「上一个版本」的名字
        if ((Test-Path -LiteralPath "$APP_DIR.rollback") -and -not (Test-Path -LiteralPath "$APP_DIR.prev")) { [void](move_dir "$APP_DIR.rollback" "$APP_DIR.prev") }
        return
    }
    foreach ($d in @("$APP_DIR.broken", "$APP_DIR.rollback", "$APP_DIR.prev")) {
        if (Test-Path -LiteralPath "$d\server.js") { [void](move_dir $d $APP_DIR); return }
    }
}

# 更新要同时放下新旧两份程序。提前说，比下载到一半失败好
function need_space {
    detect_free
    if ($FREE_MB -lt 1000) {
        die "硬盘空间不够，至少需要 1 GB，现在只剩 ${FREE_MB} MB。清出一些空间再来，酒馆和聊天记录都没有动。" "Not enough disk space: need 1 GB, have $FREE_MB MB. Free some up and try again; nothing was changed."
    }
}

# install_st [force] [-Backup]：装最新版酒馆；已经是最新版而且文件完整就跳过。
# -Backup：真的要换版本时，先备份一次聊天记录
function install_st([string]$mode = '', [switch]$Backup) {
    step '下载酒馆 SillyTavern' 'Downloading SillyTavern'
    npm_env
    restore_app
    rescue_addons
    $meta = st_latest_meta
    if (-not $meta) { die '查不到酒馆的最新版本，网络可能不稳定，请稍后重试。' 'Could not look up the latest SillyTavern version.' }
    $ver = $meta.Version
    $cur = st_version
    if ($cur -eq $ver -and (app_healthy) -and $mode -ne 'force') {
        ok "已经是最新版 $ver" "Already on the latest version $ver"
        return
    }
    if ($cur) { info "当前版本 $cur → 最新版本 $ver" "Current $cur → latest $ver" }
    need_space

    $new = "$APP_DIR.new"
    $tmp = new_tmp
    # 真的有新版本要换才备份：不然多点几次「检查更新」，5 份自动备份就全变成今天的了
    if ($Backup) {
        info '更新前先自动备份' 'Backing up before updating'
        $f = do_backup 'auto'
        if ($f) { ok $f } else { warn '备份失败，继续更新（聊天记录不会被更新动到）' 'Backup failed; continuing (updating does not touch your chats)' }
    }
    info "下载酒馆 ${ver}（约 40 MB）" "Downloading SillyTavern $ver (~40 MB)"
    # 两个源的包是同一个文件，完整性校验值一样
    $got = $false
    $bad = $false
    foreach ($u in @($meta.Url, "$NPM_FALLBACK/sillytavern/-/sillytavern-$ver.tgz")) {
        if (-not (fetch "$tmp\st.tgz" @($u))) { continue }
        if (verify_integrity "$tmp\st.tgz" $meta.Sri) { $got = $true; break }
        $bad = $true
        warn '校验不通过，换一个下载源' 'Checksum mismatch, trying another mirror'
    }
    if (-not $got -and $bad) { die '酒馆安装包校验不通过（文件可能下坏了），请重试。' 'SillyTavern package checksum mismatch.' }
    if (-not $got) { die '酒馆下载失败，请检查网络后重试。' 'SillyTavern download failed.' }

    remove_dir $new
    if (-not (extract_tgz "$tmp\st.tgz" $new 1)) { die '酒馆解压失败。' 'Failed to unpack SillyTavern.' }

    # npm 上的包不带 package-lock.json，去 GitHub 拿对应版本的锁文件，保证装的依赖和官方一致
    $lockOk = $false
    if (fetch "$tmp\package-lock.json" (gh_urls 'SillyTavern/SillyTavern' $ver 'package-lock.json') -Quiet) {
        & $NODE -e 'process.exit(require(process.argv[1]).version===process.argv[2]?0:1)' "$tmp\package-lock.json" $ver 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Copy-Item -LiteralPath "$tmp\package-lock.json" -Destination "$new\package-lock.json" -Force
            $lockOk = $true
        }
    }

    step '安装酒馆需要的组件（1～3 分钟）' 'Installing dependencies (1-3 minutes)'
    $npmArgs = @('--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error')
    $npmOk = $false
    $env:NODE_ENV = 'production'
    Push-Location -LiteralPath $new
    try {
        for ($try = 1; $try -le 2; $try++) {
            if ($lockOk) {
                & $NODE $NPM_CLI ci @npmArgs
            } else {
                & $NODE $NPM_CLI install --no-save @npmArgs
            }
            if ($LASTEXITCODE -eq 0) { $npmOk = $true; break }
            if ($try -eq 2) { break }
            # 第一次失败就换另一个源再试
            warn '安装组件失败，换个源再试一次' 'npm failed, retrying with the other registry'
            $swap = $NPM_REGISTRY
            $script:NPM_REGISTRY = $NPM_FALLBACK
            $script:NPM_FALLBACK = $swap
            npm_env
        }
    } finally {
        Pop-Location
        Remove-Item Env:\NODE_ENV -ErrorAction SilentlyContinue
    }
    if (-not $npmOk) { die '酒馆的组件没装上。' "Failed to install SillyTavern's dependencies." }
    remove_dir "$EST_HOME\runtime\npm-cache"
    remove_dir $tmp

    if ((Test-Path -LiteralPath $APP_DIR) -and -not (keep_addons $APP_DIR $new)) {
        die '你装的扩展复制不过去，硬盘可能满了。酒馆还是原来的版本，没有动。' 'Could not carry your extensions over; the disk may be full. SillyTavern was left as it was.'
    }

    # 换上新版本；旧版本留一份，新版本出问题时可以退回。
    # 重装同一个版本、修复坏掉的程序时，换下来的那份没有用，原来的「上一个版本」要留着
    $old = "$APP_DIR.prev"
    if (-not $cur -or $cur -eq $ver -or $mode -eq 'force') { $old = "$APP_DIR.broken" }
    # 上次没删干净的也清掉：只剩半份的 .broken 不能在断电后被当成好的放回来
    foreach ($d in @("$APP_DIR.broken", "$APP_DIR.rollback", $old)) { remove_dir $d }
    if ((Test-Path -LiteralPath $APP_DIR) -and -not (move_dir $APP_DIR $old)) {
        die '旧版本的酒馆文件被占用，换不了。请关掉所有酒馆窗口后重试。' 'The old SillyTavern folder is in use; close SillyTavern and try again.'
    }
    if (-not (move_dir $new $APP_DIR)) {
        if (Test-Path -LiteralPath $old) { [void](move_dir $old $APP_DIR) }
        die '换不上新版本，已经放回原来的版本。' 'Could not swap in the new version; put the old one back.'
    }
    state_set 'ADDONS' $ver
    remove_dir "$APP_DIR.broken"
    ok "酒馆 $ver 安装完成" "SillyTavern $ver installed"
}

# ------------------------------------------------------------- 配置 ---

# 酒馆默认的 DEBUG 级别会把发给 AI 的完整聊天内容写进运行记录，而诊断报告带着运行记录的末尾。
# INFO 也不行：AI Horde、NovelAI 的回复、语音转出来的文字、图片描述都是 INFO。所以改成 WARN。
# 启动时那几行（版本、网址）不受级别影响，照样看得到。
# 旧记录里可能有聊天内容，趁改配置时一起删掉。
# 启动时也要跑：旧工具箱自更新后，那一次更新走的还是旧代码
function quiet_logs {
    if (-not (Test-Path -LiteralPath $CONFIG)) { return }
    $text = [IO.File]::ReadAllText($CONFIG)
    if ($text -notmatch '(?m)^  minLogLevel: [01]') { return }
    [IO.File]::WriteAllText($CONFIG, ($text -replace '(?m)^  minLogLevel: [01]', '  minLogLevel: 2'), $UTF8)
    Get-ChildItem -LiteralPath $LOG_DIR -Filter 'st-*.log' -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}

function write_config {
    ensure_dir $DATA_DIR
    ensure_dir $LOG_DIR
    ensure_dir $BACKUP_DIR
    if (-not (Test-Path -LiteralPath $CONFIG)) {
        $text = [IO.File]::ReadAllText("$APP_DIR\default\config.yaml")
        # 没装 Git 的电脑占大多数，统一用酒馆内置的 git 功能装扩展
        $text = $text -replace '(?m)^  backend: auto(\r?)$', '  backend: builtin$1'
        [IO.File]::WriteAllText($CONFIG, $text, $UTF8)
        ok '已生成配置文件' 'Config created'
    }
    if (-not (Test-Path -LiteralPath $MARKER)) { [IO.File]::WriteAllText($MARKER, '') }
    quiet_logs
}

function seed_tokenizers {
    ensure_dir "$DATA_DIR\_cache"
    $missing = @($TOKENIZERS | Where-Object {
            $f = "$DATA_DIR\_cache\$_.json.gz"
            -not ((Test-Path -LiteralPath $f) -and (Get-Item -LiteralPath $f).Length -gt 0)
        })
    if ($missing.Count -eq 0) { return }
    step '预先下载分词器（让字数统计更准）' 'Pre-downloading tokenizers'
    foreach ($name in $missing) {
        if (fetch "$DATA_DIR\_cache\$name.json.gz" (gh_urls 'SillyTavern/SillyTavern-Tokenizers' 'main' "$name.json.gz") -Quiet) {
            ok $name
        } else {
            warn "$name 没下载到，不影响使用" "$name skipped (not required)"
        }
    }
}

# ------------------------------------------------------ 导入旧数据 ---

# 在 dir 下面最多 depth 层里找 …\data\default-user
function scan_dir([string]$dir, [int]$depth, $found) {
    if ([IO.Directory]::Exists("$dir\data\default-user")) { $found.Add("$dir\data") }
    if ($depth -le 0) { return }
    try { $subs = [IO.Directory]::GetDirectories($dir) } catch { return }
    foreach ($s in $subs) {
        $name = [IO.Path]::GetFileName($s)
        if ($name -in @('node_modules', '.git', 'public', 'AppData', '$RECYCLE.BIN', 'System Volume Information')) { continue }
        # 酒馆自己的 data 文件夹里面不用再往下翻了
        if ([IO.Directory]::Exists("$s\default-user")) { continue }
        # 跳过「我的音乐」这类链接文件夹，它们会绕回别处，还经常没权限
        try { if ([IO.File]::GetAttributes($s) -band [IO.FileAttributes]::ReparsePoint) { continue } } catch { continue }
        scan_dir $s ($depth - 1) $found
    }
}

# 找这台电脑上别的酒馆（官方安装、免安装包、STL 启动器……）的数据文件夹
function find_old_data {
    $found = New-Object 'Collections.Generic.List[string]'
    # 用户目录和各个盘根目录下的 SillyTavern*：SillyTavern、SillyTavern-release、SillyTavern-Launcher\SillyTavern…
    $tops = @(Get-ChildItem -LiteralPath $env:USERPROFILE -Directory -Filter 'SillyTavern*' -ErrorAction SilentlyContinue)
    foreach ($d in [IO.DriveInfo]::GetDrives()) {
        if ($d.DriveType -eq 'Fixed' -and $d.IsReady) {
            $tops += @(Get-ChildItem -LiteralPath $d.RootDirectory.FullName -Directory -Filter 'SillyTavern*' -ErrorAction SilentlyContinue)
        }
    }
    foreach ($d in $tops) { scan_dir $d.FullName 2 $found }

    $downloads = [string](regval 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders' '{374DE290-123F-4565-9164-39C4925E467B}')
    if (-not $downloads) { $downloads = "$env:USERPROFILE\Downloads" }
    # data\default-user 最深在第 6 层
    foreach ($d in @($EST_DESKTOP, $downloads, [Environment]::GetFolderPath('MyDocuments'))) {
        if ($d -and [IO.Directory]::Exists($d)) { scan_dir $d 4 $found }
    }

    $seen = @{}
    foreach ($p in $found) {
        $full = [IO.Path]::GetFullPath($p)
        if ($full.StartsWith("$EST_HOME\", [StringComparison]::OrdinalIgnoreCase)) { continue }
        if ($seen.ContainsKey($full.ToLower())) { continue }
        $seen[$full.ToLower()] = 1
        $full
    }
}

# 这个数据文件夹里有多少聊天和角色，帮用户认出是哪一个
function describe_data([string]$dir) {
    $chats = 0
    $chars = 0
    foreach ($u in @(Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue)) {
        if (Test-Path -LiteralPath "$($u.FullName)\chats") {
            $chats += @(Get-ChildItem -LiteralPath "$($u.FullName)\chats" -Filter '*.jsonl' -Recurse -File -ErrorAction SilentlyContinue).Count
        }
        if (Test-Path -LiteralPath "$($u.FullName)\characters") {
            $chars += @(Get-ChildItem -LiteralPath "$($u.FullName)\characters" -Filter '*.png' -File -ErrorAction SilentlyContinue).Count
        }
    }
    t "$chars 个角色、$chats 段聊天" "$chars characters, $chats chats"
}

# 导入会盖掉同名的文件，所以现在的数据没备份成功就不能往下走
function import_data([string]$src, [string]$label = '') {
    $saved = ''
    if (Test-Path -LiteralPath "$DATA_DIR\default-user") {
        info '先把现在的数据备份一下' 'Backing up current data first'
        $saved = do_backup 'before'
        if (-not $saved -or $BACKUP_SKIPPED -gt 0) {
            die '现在的数据备份不了（硬盘可能满了，或者有文件正被占用），所以没有动它。关掉酒馆、清出一些空间再试。' 'Could not back up your current data (the disk may be full, or files are in use), so nothing was changed. Close SillyTavern, free up some space and try again.'
        }
    }
    ensure_dir $DATA_DIR
    if (-not (copy_dir $src $DATA_DIR)) {
        if ($saved) { die "没有复制完，硬盘可能满了。导入之前的数据备份在 $saved" "The copy did not finish; the disk may be full. Your data from before is in $saved" }
        # 第一次安装时导入失败，不拦着安装：原来的文件还在，以后可以在工具箱里再导入
        warn '没有复制完，硬盘可能满了。原来的文件没动，清出空间后可以在工具箱里选 5 再导入一次。' 'The copy did not finish; the disk may be full. The originals are untouched; free up space and choose 5 in the toolbox to try again.'
        return
    }
    # 挨个试着恢复几份备份时，最早那份「恢复前」里才是今天的聊天，不能被后面的挤掉
    foreach ($type in 'zip', 'tar.gz') { prune $BACKUP_DIR "before-*.$type" 3 14 }
    if (-not $label) { $label = tilde $src }
    ok "已导入：$label" "Imported: $label"
}

function offer_import([string]$mode = '') {
    # 酒馆开着的时候导入，网页一保存设置就会把刚导入的盖掉
    if (st_is_running) { die '请先关掉酒馆再导入。' 'Close SillyTavern first.' }
    $list = @(find_old_data)
    if ($list.Count -eq 0) {
        if ($mode -eq 'menu') { info '没有找到别的酒馆数据。' 'No other SillyTavern data found.' }
        return
    }
    step '发现这台电脑上已经有酒馆的聊天记录' 'Found existing SillyTavern data on this PC'
    for ($i = 0; $i -lt $list.Count; $i++) {
        Write-Host ('   {0}) {1}  ' -f ($i + 1), (tilde $list[$i])) -NoNewline
        Write-Host "($(describe_data $list[$i]))" -ForegroundColor DarkGray
    }
    info '导入是「复制」，原来的文件不会被改动。' 'Importing copies the files; the originals stay untouched.'
    if (-not (is_interactive)) {
        info '（非交互模式，跳过导入）' '(non-interactive, skipping import)'
        return
    }
    $n = read_number '要导入哪一个？输入编号，直接回车跳过：' 'Import which one? Enter a number, or press Enter to skip:'
    if ($n -lt 1 -or $n -gt $list.Count) { info '跳过导入' 'Skipped'; return }
    $mine = -not $LOCK_HANDLE
    lock
    import_data $list[$n - 1]
    if ($mine) { unlock }
}

# --------------------------------------------------------- 快捷方式 ---

function script_version([string]$file) {
    $m = Select-String -LiteralPath $file -Pattern "^\`$EST_VERSION = '([^']+)'" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $m.Matches[0].Groups[1].Value } else { '' }
}

# 带 BOM、能解析、有版本号，才算是一个完好的工具箱
function script_ok([string]$file) {
    try {
        $b = [IO.File]::ReadAllBytes($file)
        if ($b.Length -lt 3 -or $b[0] -ne 0xEF -or $b[1] -ne 0xBB -or $b[2] -ne 0xBF) { return $false }
        $tokens = $null
        $errors = $null
        [void][Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors)
        # 最后一行也要在：正好断在两个函数中间的半个文件，语法上是对的
        (@($errors).Count -eq 0) -and [bool](script_version $file) -and [IO.File]::ReadAllText($file).TrimEnd().EndsWith('# end of easy-st.ps1')
    } catch {
        $false
    }
}

function install_self {
    ensure_dir $EST_HOME
    $me = $SCRIPT_PATH
    if (-not $me -or -not (Test-Path -LiteralPath $me)) { return }
    if ([IO.Path]::GetFullPath($me) -eq [IO.Path]::GetFullPath($SELF)) { return }
    # 下载缓存可能给一份旧的安装脚本，旧的不能盖掉新的工具箱
    if ((Test-Path -LiteralPath $SELF) -and (script_ok $SELF) -and (newer (script_version $SELF) $EST_VERSION)) { return }
    if (script_ok $me) {
        Copy-Item -LiteralPath $me -Destination "$SELF.new" -Force
        [void](replace_file "$SELF.new" $SELF)
        Unblock-File -LiteralPath $SELF -ErrorAction SilentlyContinue
    }
}

# 建 .lnk。不用 WScript.Shell：它按系统 ANSI 编码处理路径，英文系统上遇到中文用户名、
# 中文快捷方式名会存成 ?? 甚至直接存不了。这里先写一个空的 .lnk 文件头，
# 再用 Shell.Application（全程 Unicode）把内容填进去
function new_shortcut([string]$path, [string]$target, [string]$arguments, [string]$workdir, [string]$icon, [string]$desc) {
    $head = New-Object byte[] 80
    $head[0] = 0x4C
    ([guid]'00021401-0000-0000-C000-000000000046').ToByteArray().CopyTo($head, 4)
    $head[60] = 1
    [IO.File]::WriteAllBytes($path, $head)
    $link = (New-Object -ComObject Shell.Application).NameSpace((Split-Path -Parent $path)).ParseName((Split-Path -Leaf $path)).GetLink
    $link.Path = $target
    $link.Arguments = $arguments
    $link.WorkingDirectory = $workdir
    $link.Description = $desc
    if ($icon -and (Test-Path -LiteralPath $icon)) { $link.SetIconLocation($icon, 0) }
    $link.Save()
}

# 桌面快捷方式直接指向 powershell.exe，不经过 .bat：
# 少一层 cmd，按 Ctrl+C 时不会再问「终止批处理操作吗(Y/N)?」，杀毒软件也不爱拦
# 放三个地方：桌面、开始菜单、安装文件夹。桌面上的被删了或者放不了，还能从开始菜单打开
function make_shortcuts {
    if ($env:EST_NO_SHORTCUTS -eq '1') { return }
    $icon = "$EST_HOME\sillytavern.ico"
    if (Test-Path -LiteralPath "$APP_DIR\public\favicon.ico") {
        Copy-Item -LiteralPath "$APP_DIR\public\favicon.ico" -Destination $icon -Force
    }
    $startName = t '酒馆 SillyTavern' 'SillyTavern'
    $toolsName = t '酒馆工具箱' 'SillyTavern Toolbox'
    $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $made = @()
    $onDesktop = $false
    foreach ($dir in @($EST_DESKTOP, $EST_PROGRAMS, $EST_HOME)) {
        if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
        $start = "$dir\$startName.lnk"
        $tools = "$dir\$toolsName.lnk"
        try {
            new_shortcut $start $ps "-NoProfile -ExecutionPolicy Bypass -File `"$SELF`" start" $EST_HOME $icon (t '启动酒馆' 'Start SillyTavern')
            new_shortcut $tools $ps "-NoProfile -ExecutionPolicy Bypass -File `"$SELF`" menu" $EST_HOME $icon (t '更新、备份、诊断、卸载' 'Update, back up, diagnose, uninstall')
        } catch {
            continue
        }
        $made += $start, $tools
        if ($dir -eq $EST_DESKTOP) { $onDesktop = $true }
    }
    state_set 'SHORTCUTS' ($made -join '|')
    if ($onDesktop) {
        ok "桌面上放好了「${startName}」和「${toolsName}」" 'Shortcuts created on the Desktop'
    } else {
        $script:SHORTCUT_FAILED = $true
        warn "没能在桌面放图标。以后点开始菜单，搜索「${startName}」就能打开。" "Could not add Desktop shortcuts. Search for $startName in the Start menu."
    }
}

# ------------------------------------------------------------- 启动 ---

# 正在监听的端口和进程：@{ Port; Owner }
function listeners {
    $rows = @()
    try {
        foreach ($c in @(Get-NetTCPConnection -State Listen -ErrorAction Stop)) {
            $rows += New-Object psobject -Property @{ Port = [int]$c.LocalPort; Owner = [int]$c.OwningProcess }
        }
    } catch {
        foreach ($line in @(netstat.exe -ano -p TCP) + @(netstat.exe -ano -p TCPv6)) {
            if ($line -match '^\s*TCP\s+\S*:(\d+)\s+\S*:0\s+\S+\s+(\d+)\s*$') {
                $rows += New-Object psobject -Property @{ Port = [int]$Matches[1]; Owner = [int]$Matches[2] }
            }
        }
    }
    $rows
}

# 正在运行的「这一份」酒馆的进程号。别的酒馆（比如用户自己另装的一份）不算：
# 看 node 的命令行里是不是我们的 app\server.js。刚启动、还没开始监听端口的也算
function st_pids {
    $want = "$APP_DIR\server.js"
    try {
        foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop)) {
            if (([string]$p.CommandLine).IndexOf($want, [StringComparison]::OrdinalIgnoreCase) -ge 0) { [int]$p.ProcessId }
        }
    } catch {
        foreach ($p in @(Get-Process -Name node -ErrorAction SilentlyContinue)) {
            try { if ($p.Path -eq $NODE) { [int]$p.Id } } catch {}
        }
    }
}
# 启动窗口刚打开、还没轮到 node 的那几秒也算：它一直占着 .running
function st_is_running { (@(st_pids).Count -gt 0) -or (held_elsewhere "$EST_HOME\.running") }

function st_running_port {
    $ids = @(st_pids)
    if ($ids.Count -eq 0) { return '' }
    $ports = @(listeners | Where-Object { $ids -contains $_.Owner } | ForEach-Object { $_.Port } | Sort-Object)
    foreach ($p in $ports) { if ($p -ge $PORT_FIRST -and $p -le $PORT_LAST) { return [string]$p } }
    if ($ports.Count -gt 0) { [string]$ports[0] } else { '' }
}

# 光看有没有人监听不够：Hyper-V / WSL 会整段保留端口（常见 7900～8000），
# 那些端口谁也监听不了，所以真去占一下试试
function port_free([int]$port, $busy) {
    if ($busy -contains $port) { return $false }
    $l = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, $port)
    try { $l.Start(); $true } catch { $false } finally { try { $l.Stop() } catch {} }
}

function free_port {
    $busy = @(listeners | ForEach-Object { $_.Port })
    $pref = state_get 'PORT'
    if ($pref -match '^\d+$' -and (port_free ([int]$pref) $busy)) { return $pref }
    foreach ($p in $PORT_FIRST..$PORT_LAST) {
        if (port_free $p $busy) { return [string]$p }
    }
    ''
}

function cmd_start {
    set_title '酒馆 SillyTavern（用的时候别关这个窗口）' 'SillyTavern (keep this window open)'
    if (lock_taken) { die '另一个窗口正在安装或更新，等它跑完再启动。' 'Another window is installing or updating. Start SillyTavern once it finishes.' }
    restore_app
    if (-not (is_installed)) { die '酒馆还没装好，请重新运行安装命令。' 'SillyTavern is not installed yet.' }

    $port = st_running_port
    if ($port) {
        ok '酒馆已经在运行，已在浏览器里打开。这个窗口可以关掉。' 'SillyTavern is already running; opened it in your browser.'
        if ($env:EST_NO_BROWSER -ne '1') { Start-Process "http://127.0.0.1:$port/" }
        Start-Sleep -Seconds 3
        exit 0
    }
    # 图标连点了两次：第一个窗口还在准备，再开一份的话两份会抢着写同一份聊天记录
    $running = $null
    try { $running = open_alone "$EST_HOME\.running" } catch {}
    if (-not $running -and (Test-Path -LiteralPath "$EST_HOME\.running")) {
        ok '酒馆正在另一个窗口里启动，好了会自动打开浏览器。这个窗口可以关掉。' 'SillyTavern is starting in another window and will open your browser by itself. You can close this one.'
        Start-Sleep -Seconds 3
        exit 0
    }
    $port = free_port
    if (-not $port) {
        die "端口 ${PORT_FIRST}～$PORT_LAST 都被占用了，重启电脑后再试。" "Ports $PORT_FIRST-$PORT_LAST are all busy. Restart your PC and try again."
    }
    if ($port -ne [string]$PORT_FIRST) { warn "$PORT_FIRST 端口被别的程序占了，这次用 $port" "Port $PORT_FIRST is busy, using $port" }
    quiet_logs
    rescue_addons

    $extra = @()
    detect_proxy
    if ($PROXY_URL) {
        # 让酒馆连 OpenAI、Claude、Gemini 这些接口时也走代理
        $extra += '--requestProxyEnabled=true'
        $extra += "--requestProxyUrl=$PROXY_URL"
    }
    if ($env:EST_NO_BROWSER -eq '1') { $extra += '--browserLaunchEnabled=false' }
    if (-not $env:Path.StartsWith("$NODE_DIR;")) { $env:Path = "$NODE_DIR;$env:Path" }

    $ver = st_version
    try { Clear-Host } catch {}
    Write-Host ''
    Write-Host '  ================================================'
    Write-Host (t "      酒馆 SillyTavern $ver 正在启动……" "      Starting SillyTavern $ver...")
    Write-Host ''
    Write-Host (t '   · 启动好后浏览器会自动打开' '   · Your browser will open by itself')
    Write-Host (t '   · 用的时候【不要关掉】这个窗口' '   · Keep this window open while you use it')
    Write-Host (t '   · 用完直接关掉这个窗口就行' '   · Close this window when you are done')
    Write-Host (t "   · 浏览器没打开的话，手动访问 http://127.0.0.1:$port" "   · If the browser does not open: http://127.0.0.1:$port")
    if ($PROXY_URL) {
        $shown = safe_url $PROXY_URL
        Write-Host (t "   · 已自动使用代理 $shown" "   · Using proxy $shown")
    }
    Write-Host '  ================================================'
    Write-Host (t '   （下面滚动的英文是运行记录，不用管）' '   (The log below is for troubleshooting.)')
    Write-Host ''

    ensure_dir $LOG_DIR
    prune $LOG_DIR 'st-*.log' 4
    $log = "$LOG_DIR\st-$(stamp).log"
    Set-Location -LiteralPath $APP_DIR
    $env:NODE_ENV = 'production'
    $writer = New-Object IO.StreamWriter($log, $true, $UTF8)
    $writer.AutoFlush = $true
    $code = 0
    try {
        # 用 app\server.js 的完整路径启动，st_running_port 靠它认出「这一份」酒馆
        & $NODE "$APP_DIR\server.js" --configPath $CONFIG --dataRoot $DATA_DIR --port $port @extra 2>&1 | ForEach-Object {
            $line = redact "$_"
            Write-Host $line
            $writer.WriteLine($line)
        }
        $code = $LASTEXITCODE
    } finally {
        $writer.Close()
        if ($running) { $running.Dispose() }
    }

    Write-Host ''
    # 酒馆启动失败时自己会说 critical error，但退出码还是 0，所以两样都要看
    if ($code -eq 0 -and (Select-String -LiteralPath $log -Pattern 'A critical error has occurred' -Quiet -Encoding UTF8)) { $code = 1 }
    # -1073741510 是 Ctrl+C 结束时 Windows 给的退出码
    if ($code -ne 0 -and $code -ne 130 -and $code -ne -1073741510) {
        err "酒馆意外退出了（错误码 ${code}）。" "SillyTavern exited unexpectedly (code $code)."
        info "运行记录：$log" "Log: $log"
        offer_repair $log
        info '可以打开「酒馆工具箱」选「诊断」生成报告。' 'Run Diagnose from the toolbox for a report.'
    } else {
        ok '酒馆已关闭。' 'SillyTavern stopped.'
    }
    pause
    exit $code
}

# 酒馆因为程序文件缺了、坏了而起不来时，问一句就重新下载一份。聊天记录在 data 里，不会动
function offer_repair([string]$log) {
    if (-not (Select-String -LiteralPath $log -Pattern 'Cannot find (module|package)|MODULE_NOT_FOUND|SyntaxError' -Quiet -Encoding UTF8)) { return }
    if (-not (is_interactive)) { return }
    warn '看起来酒馆的程序文件不完整。' "SillyTavern's program files look incomplete."
    if (-not (ask '现在重新下载修复吗？（聊天记录不会动）' 'Download a fresh copy now? (Your chats are not touched.)' 'y')) { return }
    cmd_repair
    ok '修好了，再启动一次试试。' 'Repaired. Try starting it again.'
}

function cmd_repair {
    # 启动失败后走到这里时，当前文件夹还是 app；Windows 上被占着的文件夹改不了名
    Set-Location -LiteralPath $EST_HOME
    if (st_is_running) { die '请先关掉酒馆再修复。' 'Close SillyTavern first.' }
    detect_system
    lock
    choose_sources
    install_node
    install_st 'force'
    write_config
    remove_dir $TMP_ROOT
    unlock
}

# ------------------------------------------------------------- 备份 ---

# 把 data 和 config.yaml 打成 zip。用 .NET 自己写：中文文件名一律存 UTF-8，换台电脑也不乱码。
# 缓存类的文件夹不备份，能自己重新生成。返回没备份上的文件数（被别的程序锁住的）
function zip_data([string]$zipPath) {
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $skipped = 0
    $base = "$EST_HOME\"
    $exclude = @('data\_cache\', 'data\_webpack\', 'data\_uploads\')
    $zip = [IO.Compression.ZipFile]::Open($zipPath, [IO.Compression.ZipArchiveMode]::Create)
    try {
        $files = @([IO.Directory]::GetFiles($DATA_DIR, '*', [IO.SearchOption]::AllDirectories))
        if (Test-Path -LiteralPath $CONFIG) { $files += $CONFIG }
        foreach ($file in $files) {
            $rel = $file.Substring($base.Length)
            $skip = $false
            foreach ($e in $exclude) { if ($rel.StartsWith($e, [StringComparison]::OrdinalIgnoreCase)) { $skip = $true } }
            if ($skip) { continue }
            # 酒馆开着时备份很常见：别的程序正在写的文件也照样读
            $in = $null
            try {
                $in = New-Object IO.FileStream($file, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]'ReadWrite, Delete'))
                $entry = $zip.CreateEntry($rel.Replace('\', '/'), [IO.Compression.CompressionLevel]::Fastest)
                try { $entry.LastWriteTime = [IO.File]::GetLastWriteTime($file) } catch {}
            } catch {
                if ($in) { $in.Dispose() }
                $skipped++
                continue
            }
            # 写到一半出错（硬盘满了）不能算「跳过一个文件」，要让整个备份失败
            $out = $entry.Open()
            try { $in.CopyTo($out) } finally { $out.Dispose(); $in.Dispose() }
        }
    } finally {
        $zip.Dispose()
    }
    $skipped
}

# 路径超过 260 个字符的文件，5.1 底下的 .NET 打不开（角色名很长时就会：聊天记录的路径里它要出现两次）。
# 这时改用 npm 自带的 tar 库打成 .tar.gz，恢复时两种都认。有一个文件没打进去就算失败
$TAR_JS = 'let bad=0;require(process.argv[1]).c({file:process.argv[2],cwd:process.argv[3],gzip:{level:1},portable:true,sync:true,' +
    'filter:p=>!/^data.(_cache|_webpack|_uploads)([^a-z]|$)/.test(p),onwarn:()=>{bad=1}},process.argv.slice(4));process.exit(bad)'
function tar_data([string]$file) {
    $lib = "$NODE_DIR\node_modules\npm\node_modules\tar"
    if (-not (Test-Path -LiteralPath $NODE) -or -not (Test-Path -LiteralPath $lib)) { return $false }
    $items = @('data')
    if (Test-Path -LiteralPath $CONFIG) { $items += 'config.yaml' }
    & $NODE -e $TAR_JS $lib $file $EST_HOME @items 2>&1 | Out-Null
    ($LASTEXITCODE -eq 0) -and (Test-Path -LiteralPath $file)
}

# do_backup [类型]：打包到 backups\，返回文件路径；没备份上的文件数记在 $BACKUP_SKIPPED 里。
# auto 是更新前的，只留最近 5 份；before 是恢复、导入之前的，单独算，
# 不然挨个试着恢复时，会把正要恢复的那份旧备份挤掉
function do_backup([string]$kind = 'manual') {
    $script:BACKUP_SKIPPED = 0
    if (-not (Test-Path -LiteralPath $DATA_DIR)) { return $null }
    $base = "$BACKUP_DIR\$kind-$(stamp)"
    $f = "$base.zip"
    # 做完了才改成正式的名字：备份到一半窗口被关掉，不会留下一个看着正常、其实不全的备份
    $made = $false
    try {
        ensure_dir $BACKUP_DIR
        $script:BACKUP_SKIPPED = zip_data "$f.part"
        $made = $true
    } catch {}
    if ((-not $made -or $BACKUP_SKIPPED -gt 0) -and (tar_data "$base.tar.gz.part")) {
        Remove-Item -LiteralPath "$f.part" -Force -ErrorAction SilentlyContinue
        $f = "$base.tar.gz"
        $made = $true
        $script:BACKUP_SKIPPED = 0
    }
    if ($made) { try { [IO.File]::Move("$f.part", $f) } catch { $made = $false } }
    foreach ($type in 'zip', 'tar.gz') { Remove-Item -LiteralPath "$base.$type.part" -Force -ErrorAction SilentlyContinue }
    if (-not $made) { return $null }
    if ($BACKUP_SKIPPED -gt 0) { warn "有 $BACKUP_SKIPPED 个文件正被占用，没备份上" "$BACKUP_SKIPPED file(s) were in use and skipped" }
    foreach ($type in 'zip', 'tar.gz') { prune $BACKUP_DIR "auto-*.$type" 5 }
    $f
}

function cmd_backup {
    step '备份聊天记录和设置' 'Backing up your data'
    lock
    $f = do_backup 'manual'
    if (-not $f) { die '备份失败，硬盘可能满了。清出一些空间再试。' 'Backup failed; the disk may be full. Free up some space and try again.' }
    unlock
    ok "备份好了：${f}（$(size_text $f)）" "Backup saved: $f ($(size_text $f))"
    warn '备份里有你的聊天记录和 API 密钥，只拷给自己，别发给别人。' 'This backup contains your chats and API keys. Keep it to yourself.'
    if ($env:EST_NO_BROWSER -ne '1') { Start-Process explorer.exe -ArgumentList "/select,`"$f`"" }
}

function backup_list {
    $items = @()
    $items += @(Get-ChildItem -LiteralPath $BACKUP_DIR -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*.zip' -or $_.Name -like '*.tar.gz' })
    $downloads = [string](regval 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders' '{374DE290-123F-4565-9164-39C4925E467B}')
    if (-not $downloads) { $downloads = "$env:USERPROFILE\Downloads" }
    # 桌面和下载文件夹（微信、浏览器存的文件常在这里）只认备份的文件名。
    # Mac 版做的 .tar.gz 备份也认，换电脑时直接拷过来就能恢复
    $backup = '^(酒馆数据备份|SillyTavern-backup|manual|auto|before|final)-.*\.(zip|tar\.gz)$'
    foreach ($d in @($EST_DESKTOP, $downloads, $env:USERPROFILE)) {
        if ($d -and (Test-Path -LiteralPath $d)) {
            $items += @(Get-ChildItem -LiteralPath $d -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match $backup })
        }
    }
    $items | Sort-Object LastWriteTime -Descending
}

function cmd_restore {
    if (st_is_running) { die '请先关掉酒馆再恢复。' 'Close SillyTavern first.' }
    $list = @(backup_list)
    if ($list.Count -eq 0) { info '还没有备份。' 'No backups yet.'; return }
    step '选一个备份恢复（越靠上越新）' 'Pick a backup to restore (newest first)'
    for ($i = 0; $i -lt $list.Count; $i++) {
        Write-Host ('   {0}) {1}  ' -f ($i + 1), $list[$i].Name) -NoNewline
        Write-Host "($(size_text $list[$i].FullName))" -ForegroundColor DarkGray
    }
    if (-not (is_interactive)) { return }
    $n = read_number '输入编号，直接回车取消：' 'Enter a number, or press Enter to cancel:'
    if ($n -lt 1 -or $n -gt $list.Count) { return }
    $f = $list[$n - 1]
    lock
    # 名字越短越好：聊天记录的文件名很长，解压的地方再深一点就超过 Windows 的路径长度了
    $tmp = "$EST_HOME\.r"
    if ($f.Name -like '*.zip') { $okx = unzip $f.FullName $tmp } else { $okx = extract_tgz $f.FullName $tmp 0 }
    if (-not $okx -or -not (Test-Path -LiteralPath "$tmp\data")) {
        die '这个备份打不开或者不完整（可能没传完），也可能是硬盘满了。现在的数据没有动。重新拷一次再试。' 'This backup cannot be read or is incomplete (a cut-off copy?), or the disk is full. Your current data was not touched. Copy it over again and retry.'
    }
    # 0.4.0 以前在 Mac 上做的备份里夹着「._名字」的附加信息文件，不是真的角色卡和聊天
    Get-ChildItem -LiteralPath "$tmp\data" -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Name.StartsWith('._') } |
        Remove-Item -Force -ErrorAction SilentlyContinue
    # 恢复前 import_data 会先把现在的数据再备份一份，恢复错了还能回来
    import_data "$tmp\data" $f.Name
    remove_dir $tmp
    unlock
}

# ------------------------------------------------------------- 更新 ---

function self_update {
    $new = "$SELF.new"
    if (fetch $new (gh_urls $EST_REPO $EST_BRANCH 'windows/easy-st.ps1') -Quiet) {
        $newVer = script_version $new
        # 只往新版本走：jsDelivr 发版后几个小时内还可能给旧文件。
        # 先检查能不能解析、有没有下完，下坏了或者被网页替换了都不会覆盖
        # 新文件就放在旁边，换上只是改名，断电也不会留下半个工具箱
        if ((newer $newVer $EST_VERSION) -and (script_ok $new) -and (replace_file $new $SELF)) {
            ok "工具箱已更新到 ${newVer}。关掉工具箱再打开，才能看到新功能。" "Toolbox updated to $newVer. Close the toolbox and open it again to see what is new."
        }
    }
    if (Test-Path -LiteralPath $SELF) { Remove-Item -LiteralPath $new -Force -ErrorAction SilentlyContinue }
}

function cmd_update {
    if (-not (is_installed)) { die '酒馆还没装好，请重新运行安装命令。' 'SillyTavern is not installed yet.' }
    if (st_is_running) { die '酒馆正在运行。请先关掉酒馆的黑色窗口，再来更新。' 'SillyTavern is running. Close it first.' }
    detect_system
    lock
    choose_sources
    # 粘贴安装命令进来的，跑的是刚下载的新脚本，装好的那份可能还是旧的
    install_self
    self_update
    install_node
    install_st -Backup
    write_config
    seed_tokenizers
    bundle_cardsmith
    make_shortcuts
    state_set 'SETUP' 'done'
    remove_dir $TMP_ROOT
    unlock
    ok '更新完成' 'Update finished'
}

function cmd_rollback {
    if (-not (Test-Path -LiteralPath "$APP_DIR.prev")) { die '没有可以退回的旧版本。' 'No previous version to roll back to.' }
    if (st_is_running) { die '请先关掉酒馆再退回。' 'Close SillyTavern first.' }
    $cur = st_version
    $prev = st_version "$APP_DIR.prev"
    if (-not (ask "从 $cur 退回到 ${prev}？" "Roll back from $cur to ${prev}?" 'y')) { return }
    lock
    # 更新以后新装的扩展也带过去
    if (-not (keep_addons $APP_DIR "$APP_DIR.prev")) {
        die '你装的扩展复制不过去，硬盘可能满了。版本没有变。' 'Could not carry your extensions over; the disk may be full. The version was not changed.'
    }
    remove_dir "$APP_DIR.rollback"
    if (-not (move_dir $APP_DIR "$APP_DIR.rollback")) { die '酒馆文件被占用，退不回去，版本没有变。' 'SillyTavern files are in use; the version was not changed.' }
    if (-not (move_dir "$APP_DIR.prev" $APP_DIR)) {
        [void](move_dir "$APP_DIR.rollback" $APP_DIR)
        die '退回失败，版本没有变。' 'Could not roll back; the version was not changed.'
    }
    [void](move_dir "$APP_DIR.rollback" "$APP_DIR.prev")
    state_set 'ADDONS' (st_version)
    unlock
    ok "已退回到 $prev" "Rolled back to $prev"
}

# ------------------------------------------------------------- 诊断 ---

function cmd_doctor {
    detect_system
    step '正在检查……' 'Checking...'
    $out = New-Object 'Collections.Generic.List[string]'
    $out.Add("Easy SillyTavern $EST_VERSION diagnostics  $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
    $out.Add("$WIN_NAME $WIN_DISPLAY build=$WIN_BUILD  arch=$ARCH  ps=$($PSVersionTable.PSVersion)  free=${FREE_MB}MB  lang=$EST_LANG  curl=$([bool]$CURL)  tar=$([bool]$TAR)")
    $inst = 'no'
    if (is_installed) { $inst = 'yes' }
    $out.Add("home=$(tilde $EST_HOME)  installed=$inst")
    $nv = node_version
    if (-not $nv) { $nv = 'none' }
    $out.Add("node=$nv  want_major=$NODE_MAJOR")
    $prev = 'no'
    if (Test-Path -LiteralPath "$APP_DIR.prev") { $prev = 'yes' }
    $out.Add("sillytavern=$(st_version)  prev=$prev")
    $st = ''
    if (Test-Path -LiteralPath $STATE) { $st = [IO.File]::ReadAllLines($STATE) -join ' ' }
    $out.Add("state: $(tilde $st)")
    detect_proxy
    $out.Add("proxy=$(if ($PROXY_URL) { safe_url $PROXY_URL } else { 'none' }) src=$PROXY_SRC dead=$(safe_url $PROXY_DEAD)")
    $rp = st_running_port
    if (-not $rp) { $rp = 'none' }
    $out.Add("running_port=$rp")
    $ls = @(listeners)
    foreach ($p in 8000..8002) {
        $who = ''
        foreach ($l in @($ls | Where-Object { $_.Port -eq $p } | Select-Object -First 1)) {
            $name = '?'
            try { $name = (Get-Process -Id $l.Owner -ErrorAction Stop).ProcessName } catch {}
            $who = "$name pid=$($l.Owner)"
        }
        $out.Add("port ${p}: $who")
    }
    $out.Add('--- network (http_code seconds)')
    apply_proxy
    $urls = @(
        'https://registry.npmjs.org/sillytavern/latest', 'https://registry.npmmirror.com/sillytavern/latest',
        'https://nodejs.org/dist/index.json', 'https://cdn.npmmirror.com/binaries/node/index.json',
        'https://raw.githubusercontent.com/SillyTavern/SillyTavern/release/package.json',
        'https://fastly.jsdelivr.net/gh/SillyTavern/SillyTavern@release/package.json',
        'https://api.openai.com', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com',
        'https://api.deepseek.com')
    $res = probe_all $urls
    foreach ($u in $urls) { $out.Add("$u $($res[$u])") }
    $out.Add('--- config (non-default keys)')
    if ((Test-Path -LiteralPath $CONFIG) -and (Test-Path -LiteralPath "$APP_DIR\default\config.yaml")) {
        $def = @{}
        foreach ($line in [IO.File]::ReadAllLines("$APP_DIR\default\config.yaml")) { $def[$line] = 1 }
        $diff = @([IO.File]::ReadAllLines($CONFIG) | Where-Object { -not $def.ContainsKey($_) -and $_ -notmatch 'pass|token|secret|key|username' })
        foreach ($line in ($diff | Select-Object -First 30)) { $out.Add("> $line") }
    }
    $out.Add('--- last log')
    $last = Get-ChildItem -LiteralPath $LOG_DIR -Filter 'st-*.log' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($last) {
        foreach ($line in @(scrub_log @(Get-Content -LiteralPath $last.FullName -Tail 80 -Encoding UTF8))) { $out.Add((tilde $line)) }
    }
    $lines = [string[]]@($out | ForEach-Object { redact $_ })
    # 桌面可能写不进去（比如 Defender 的「受控制文件夹访问」），写不进去就换地方。
    # 带 BOM，老版本的记事本才认得出是 UTF-8
    $name = "$(t '酒馆诊断报告' 'SillyTavern-diagnostics')-$(stamp).txt"
    $report = ''
    foreach ($dir in @($EST_DESKTOP, $EST_HOME, $env:USERPROFILE)) {
        if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
        try {
            [IO.File]::WriteAllLines("$dir\$name", $lines, $UTF8BOM)
            $report = "$dir\$name"
            break
        } catch {}
    }
    if (-not $report) { die '找不到能写报告的文件夹。' 'No writable folder for the report.' }
    ok "报告在：$report" "Report saved: $report"
    info '密钥、代理密码和聊天内容都已经去掉了，可以发给帮你的人。发之前也可以自己看一眼。' 'API keys, proxy passwords and chats have been taken out, so you can share it. Feel free to read it first.'
    if ($env:EST_NO_BROWSER -ne '1') { Start-Process notepad.exe -ArgumentList "`"$report`"" }
}

# ------------------------------------------------------------- 卸载 ---

# 能打开、里面真的有东西，才算一份好的备份
function backup_ok([string]$file) {
    if ($file -like '*.tar.gz') {
        & $NODE -e 'let n=0,bad=0;require(process.argv[1]).t({file:process.argv[2],sync:true,onentry:()=>{n++},onwarn:()=>{bad=1}});process.exit(n&&!bad?0:1)' "$NODE_DIR\node_modules\npm\node_modules\tar" $file 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    }
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $z = [IO.Compression.ZipFile]::OpenRead($file)
        try { $z.Entries.Count -gt 0 } finally { $z.Dispose() }
    } catch { $false }
}

function cmd_uninstall {
    if (-not (Test-Path -LiteralPath $MARKER) -or -not (safe_home)) {
        die "$EST_HOME 不是 Easy SillyTavern 的安装目录，不敢删。" "$EST_HOME does not look like an Easy SillyTavern install; refusing to delete it."
    }
    if (st_is_running) { die '请先关掉酒馆再卸载。' 'Close SillyTavern first.' }
    step '卸载酒馆' 'Uninstall'
    if ((Test-Path -LiteralPath "$DATA_DIR\default-user") -and
        (ask '先把聊天记录和角色卡备份到桌面吗？（强烈建议）' 'Save your chats and characters to the Desktop first? (recommended)' 'y')) {
        $keep = do_backup 'final'
        if (-not $keep -or $BACKUP_SKIPPED -gt 0 -or -not (backup_ok $keep)) { die '备份不完整，没有卸载。关掉占用着数据文件夹的程序再试。' 'The backup is incomplete, so nothing was removed. Close the programs that use the data folder and try again.' }
        $ext = if ($keep -like '*.tar.gz') { 'tar.gz' } else { 'zip' }
        # 备份绝不能留在马上要删的文件夹里。桌面放不了就放用户文件夹
        foreach ($dir in @($EST_DESKTOP, $env:USERPROFILE)) {
            if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
            $dest = "$dir\$(t '酒馆数据备份' 'SillyTavern-backup')-$(stamp).$ext"
            try { Move-Item -LiteralPath $keep -Destination $dest -ErrorAction Stop; $keep = $dest; break } catch {}
        }
        if ($keep.StartsWith("$EST_HOME\", [StringComparison]::OrdinalIgnoreCase)) {
            die "备份没地方放（还在 ${keep}），为了安全没有卸载。" "There is nowhere to put the backup (it is still at $keep); nothing was removed."
        }
        ok "备份在：$keep" "Backup: $keep"
    }
    $olds = @(Get-ChildItem -LiteralPath $BACKUP_DIR -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '\.(zip|tar\.gz)$' }).Count
    if ($olds -gt 0) {
        warn "以前做的 $olds 份备份也在这个文件夹里，会一起删掉。想留着就先回答 n，去 $BACKUP_DIR 拷出来。" "This folder also holds $olds earlier backups, which will be deleted too. To keep them, answer n and copy them from $BACKUP_DIR first."
    }
    if (-not (ask "确定删除 $EST_HOME 吗？" "Delete ${EST_HOME}?" 'n')) { info '已取消' 'Cancelled'; return }
    lock
    unlock
    $s = state_get 'SHORTCUTS'
    foreach ($lnk in $s.Split('|')) {
        if ($lnk) { Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue }
    }
    Set-Location -LiteralPath $env:USERPROFILE
    # Set-Location 只改 PowerShell 自己的，进程的当前文件夹还占着安装文件夹（快捷方式就是从那里启动的）
    [Environment]::CurrentDirectory = $env:USERPROFILE
    # 先趁 node 还在，用它删 app 这些路径很深的文件夹，最后再删 node 自己
    foreach ($child in @(Get-ChildItem -LiteralPath $EST_HOME -Force -ErrorAction SilentlyContinue)) {
        if ($child.Name -eq 'runtime') { continue }
        if ($child.PSIsContainer) { remove_dir $child.FullName } else { Remove-Item -LiteralPath $child.FullName -Force -ErrorAction SilentlyContinue }
    }
    remove_dir $EST_HOME
    if (Test-Path -LiteralPath $EST_HOME) {
        # 标记放回去：不然以后重装时，会以为这是别人的文件夹，不肯装
        try { [IO.File]::WriteAllText($MARKER, '') } catch {}
        warn "有些文件没删掉，可以重启电脑后手动删除：$EST_HOME" "Some files could not be removed: $EST_HOME"
    } else {
        ok '已卸载。' 'Uninstalled.'
    }
    pause
    exit 0
}

# ------------------------------------------------------ 写卡助手 ---

# Cardsmith：写角色卡、试玩体检的扩展。按仓库里 files.txt 的清单逐个下载，走和工具箱自更新一样的镜像，
# 国内不用翻墙。装在 default-user 的扩展文件夹里，文件夹名和酒馆自己「Install extension」装的一样
$CARDSMITH_REPO = 'Horace-Maxwell/SillyTavern-Cardsmith'
# 下载并装好。成功返回 true，失败返回 false，原因放在 $CS_FAIL 里，由调用的地方决定要不要停下来
$CS_FAIL = @('', '')
function get_cardsmith {
    $ext = "$DATA_DIR\default-user\extensions"
    $dest = "$ext\SillyTavern-Cardsmith"
    step '下载写卡助手 Cardsmith' 'Downloading Cardsmith'
    # 放在工具箱自己的 tmp 里：和扩展文件夹在同一个盘，才能直接挪过去
    $tmp = new_tmp
    ensure_dir "$tmp\new"
    # 用最新发布的版本号（v1.2.3），这样所有文件都来自同一个版本；jsDelivr 对 @main 会缓存好几个小时，
    # 新旧文件混在一起扩展就打不开。查不到版本号才退回 main。
    $ref = 'main'
    if (fetch "$tmp\versions.json" @("https://data.jsdelivr.com/v1/package/gh/$CARDSMITH_REPO") -Quiet) {
        try {
            $vers = @((Get-Content -LiteralPath "$tmp\versions.json" -Raw -Encoding UTF8 | ConvertFrom-Json).versions)
            if ($vers.Count -gt 0 -and $vers[0] -match '^[0-9][0-9.]*$') { $ref = "v$($vers[0])" }
        } catch { }
    }
    if (-not (fetch "$tmp\files.txt" (gh_urls $CARDSMITH_REPO $ref 'files.txt') -Quiet)) {
        remove_dir $tmp
        $script:CS_FAIL = @('下载失败，请检查网络后再试一次。', 'Download failed. Check the network and try again.')
        return $false
    }
    foreach ($line in [IO.File]::ReadAllLines("$tmp\files.txt")) {
        $f = $line.Trim()
        if (-not $f -or $f.Contains('..') -or $f.StartsWith('/')) { continue }
        $target = Join-Path "$tmp\new" ($f -replace '/', '\')
        ensure_dir (Split-Path -Parent $target)
        if (-not (fetch $target (gh_urls $CARDSMITH_REPO $ref $f) -Quiet)) {
            remove_dir $tmp
            $script:CS_FAIL = @("下载 $f 失败，请检查网络后再试一次。", "Could not download $f. Check the network and try again.")
            return $false
        }
    }
    if (-not (Test-Path -LiteralPath "$tmp\new\manifest.json")) {
        remove_dir $tmp
        $script:CS_FAIL = @('下载的文件不完整，请再试一次。', 'The download is incomplete. Try again.')
        return $false
    }
    ensure_dir $ext
    remove_dir "$dest.old"
    # 杀毒软件或打开着的资源管理器会短暂占住文件夹：挪不动就停下，绝不把新文件塞进旧文件夹里
    if ((Test-Path -LiteralPath $dest) -and -not (move_dir $dest "$dest.old")) {
        remove_dir $tmp
        $script:CS_FAIL = @('扩展文件夹正被别的程序占用。关掉打开着它的窗口，再试一次。', 'The extension folder is in use by another program. Close any window showing it and try again.')
        return $false
    }
    if (-not (move_dir "$tmp\new" $dest)) {
        if (Test-Path -LiteralPath "$dest.old") { [void](move_dir "$dest.old" $dest) }
        remove_dir $tmp
        $script:CS_FAIL = @('装不进扩展文件夹。', 'Could not write to the extensions folder.')
        return $false
    }
    remove_dir "$dest.old"
    remove_dir $tmp
    $v = ((Get-Content -LiteralPath "$dest\manifest.json" -Raw -Encoding UTF8) | ConvertFrom-Json).version
    state_set 'CARDSMITH' 'done'
    ok "写卡助手 Cardsmith $v 已装好" "Cardsmith $v is installed"
    return $true
}

function cmd_cardsmith {
    if (-not (is_installed)) { die '酒馆还没装好，请重新运行安装命令。' 'SillyTavern is not installed yet.' }
    $dest = "$DATA_DIR\default-user\extensions\SillyTavern-Cardsmith"
    if (Test-Path -LiteralPath "$dest\.git") {
        info 'Cardsmith 是在酒馆里用「Install extension」装的。请在酒馆的扩展面板里点「Manage extensions」更新它。' 'Cardsmith was installed from inside SillyTavern. Update it there: Extensions, Manage extensions.'
        return
    }
    detect_system
    lock
    choose_sources
    if (-not (get_cardsmith | Select-Object -Last 1)) { die $script:CS_FAIL[0] $script:CS_FAIL[1] }
    unlock
    info '酒馆开着的话，刷新一下网页。然后点输入框旁边的魔法棒，选「Cardsmith: Story Bible」。' 'If SillyTavern is open, refresh the page. Then click the magic wand next to the message box and choose "Cardsmith: Story Bible".'
}

# 安装、更新酒馆时顺手装好或更新写卡助手。它只是附带的：下载失败提醒一句就接着走，绝不拖垮安装。
# 装过一次以后被用户删掉的，不再自己装回来；在酒馆里装的（有 .git）也不碰。
# -New：还没装过就装上（安装时）；不给就只更新已经有的（更新时）
function bundle_cardsmith([switch]$New) {
    if ($env:EST_NO_CARDSMITH -eq '1') { return }
    $dest = "$DATA_DIR\default-user\extensions\SillyTavern-Cardsmith"
    if (Test-Path -LiteralPath "$dest\.git") { return }
    if (-not (Test-Path -LiteralPath $dest) -and (-not $New -or (state_get 'CARDSMITH') -eq 'done')) { return }
    $done = $false
    try { $done = get_cardsmith | Select-Object -Last 1 } catch { }
    if (-not $done) {
        warn '写卡助手这次没装上，不影响用酒馆。以后可以在工具箱里选 10 再装。' 'Cardsmith could not be installed this time; SillyTavern works without it. Choose 10 in the toolbox to try again.'
    }
}

# ------------------------------------------------------------- 菜单 ---

function cmd_menu {
    set_title '酒馆工具箱' 'SillyTavern Toolbox'
    while ($true) {
        try { Clear-Host } catch {}
        Write-Host ''
        Write-Host "  ==============  $(t '酒馆工具箱' 'SillyTavern Toolbox')  =============="
        Write-Host "  $(t '酒馆版本' 'Version'): $(st_version)    $(t '工具箱' 'Toolbox'): $EST_VERSION"
        Write-Host ''
        Write-Host "   1) $(t '启动酒馆' 'Start SillyTavern')"
        Write-Host "   2) $(t '检查更新' 'Check for updates')"
        Write-Host "   3) $(t '备份聊天记录和设置' 'Back up data')"
        Write-Host "   4) $(t '打开数据文件夹（角色卡、聊天记录在这里）' 'Open the data folder')"
        Write-Host "   5) $(t '从别的酒馆导入聊天记录' 'Import data from another SillyTavern')"
        Write-Host "   6) $(t '从备份恢复' 'Restore from a backup')"
        Write-Host "   7) $(t '诊断（出问题时用，生成报告）' 'Diagnose (creates a report)')"
        Write-Host "   8) $(t '退回上一个版本' 'Roll back to the previous version')"
        Write-Host "   9) $(t '卸载' 'Uninstall')"
        Write-Host "  10) $(t '安装或更新写卡助手 Cardsmith' 'Install or update Cardsmith (card-writing helper)')"
        Write-Host "   0) $(t '退出' 'Quit')"
        Write-Host ''
        Write-Host "  $(t '输入数字后按回车：' 'Choose:') " -NoNewline
        $c = [Console]::ReadLine()
        if ($null -eq $c) { exit 0 }
        switch ($c.Trim()) {
            '1' { cmd_start }
            '2' { cmd_update; pause }
            '3' { cmd_backup; pause }
            '4' { if (Test-Path -LiteralPath "$DATA_DIR\default-user") { open_folder "$DATA_DIR\default-user" } else { ensure_dir $DATA_DIR; open_folder $DATA_DIR } }
            '5' { offer_import 'menu'; pause }
            '6' { cmd_restore; pause }
            '7' { cmd_doctor; pause }
            '8' { cmd_rollback; pause }
            '9' { cmd_uninstall; pause }
            '10' { cmd_cardsmith; pause }
            '0' { exit 0 }
            'q' { exit 0 }
        }
    }
}

# ------------------------------------------------------------- 安装 ---

# 安装文件夹以后会被整个删掉（卸载），所以绝不能是盘符、用户文件夹、系统文件夹，或者它们的上一层
function safe_home {
    if ($EST_HOME -notmatch '^([A-Za-z]:|\\\\[^\\]+\\[^\\]+)\\.') { return $false }
    foreach ($p in @($env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA, $env:SystemRoot, $env:ProgramFiles, $EST_DESKTOP)) {
        if ($p -and "$($p.TrimEnd('\'))\".StartsWith("$EST_HOME\", [StringComparison]::OrdinalIgnoreCase)) { return $false }
    }
    $true
}

# 这个文件夹里已经有别的东西，而且不是我们装的（以前装到一半的会留下 state.env）
function foreign_home {
    if (-not (Test-Path -LiteralPath $EST_HOME) -or @(Get-ChildItem -LiteralPath $EST_HOME -Force -ErrorAction SilentlyContinue).Count -eq 0) { return $false }
    foreach ($f in @($MARKER, $STATE, "$EST_HOME\.lock")) { if (Test-Path -LiteralPath $f) { return $false } }
    $true
}

function cmd_install {
    set_title '安装酒馆 SillyTavern' 'Installing SillyTavern'
    Write-Host ''
    Write-Host '  ================================================'
    Write-Host (t '      酒馆 SillyTavern 一键安装' '      SillyTavern one-click installer')
    Write-Host (t '      不需要管理员权限，全程大约 2～5 分钟' '      No admin rights needed, about 2-5 minutes')
    Write-Host '  ================================================'
    detect_system
    step '检查这台电脑' 'Checking this PC'
    $chip = $ARCH
    if ($ARCH -eq 'arm64') { $chip = t 'ARM 芯片' 'ARM' } elseif ($ARCH -eq 'x86') { $chip = t '32 位' '32-bit' }
    info "$WIN_NAME $WIN_DISPLAY ($WIN_BUILD) · $chip"
    if (-not $NODE_MAJOR) {
        die "这台电脑的系统太旧了（${WIN_NAME}），酒馆最低需要 Windows 10。" "$WIN_NAME is too old; SillyTavern needs Windows 10 or newer."
    }
    if ($ARCH -eq 'x86') {
        warn '32 位系统只能用 Node.js 22，以后可能装不了新版酒馆，建议换 64 位系统。' '32-bit Windows: falling back to Node.js 22.'
    }
    if (-not (safe_home) -or (foreign_home)) {
        err "不能装在 ${EST_HOME}：卸载时会删掉整个文件夹。请把 EST_HOME 设成一个新的、单独的文件夹，要写完整路径。" "Cannot install into ${EST_HOME}: uninstalling deletes the whole folder. Set EST_HOME to a new folder of its own, as a full path."
        pause
        exit 1
    }
    if (is_installed) {
        # Windows 上运行中的程序文件删不掉，不先关掉的话换版本会失败
        if (st_is_running) { die '酒馆正在运行。请先关掉酒馆的黑色窗口，再来安装。' 'SillyTavern is running. Close it first.' }
        ok "之前已经装过（$(st_version)），这次会检查更新并修复" "Already installed ($(st_version)); updating and repairing"
    }
    # 先拿锁，顺便清掉上次装到一半留下的，再看空间够不够
    lock
    detect_free
    if ($FREE_MB -lt 1500) {
        die "硬盘空间不够，至少需要 1.5 GB，现在只剩 ${FREE_MB} MB。" "Not enough disk space: need 1.5 GB, have $FREE_MB MB."
    }
    ok '可以安装' 'Ready to install'

    choose_sources
    install_self
    install_node
    install_st
    write_config
    seed_tokenizers
    if (-not (Test-Path -LiteralPath "$DATA_DIR\default-user")) { offer_import }
    bundle_cardsmith -New
    make_shortcuts
    state_set 'SETUP' 'done'
    remove_dir $TMP_ROOT
    unlock

    $done = t '  安装完成！以后双击桌面上的「酒馆 SillyTavern」就能用。' '  Done! Double-click "SillyTavern" on your Desktop to start it.'
    if ($SHORTCUT_FAILED) { $done = t '  安装完成！以后点开始菜单，搜索「酒馆 SillyTavern」就能用。' '  Done! Search for SillyTavern in the Start menu to start it.' }
    Write-Host ''
    Write-Host '  ================================================' -ForegroundColor Green
    Write-Host "  $done" -ForegroundColor Green
    Write-Host '  ================================================' -ForegroundColor Green
    if ($env:EST_NO_START -eq '1') { return }
    if (ask '现在就启动酒馆吗？' 'Start SillyTavern now?' 'y') {
        cmd_start
    }
    pause
}

function usage {
    Write-Host "Easy SillyTavern $EST_VERSION (Windows)"
    Write-Host 'usage: easy-st.ps1 [install|start|menu|update|backup|restore|import|doctor|rollback|repair|uninstall|cardsmith]'
}

# 没料到的错误也给一句人话，并且停住窗口，不要一闪就没了
trap {
    err "出了意外的错误：$($_.Exception.Message)" "Unexpected error: $($_.Exception.Message)"
    Write-Host "  $($_.InvocationInfo.PositionMessage)" -ForegroundColor DarkGray
    if ($LOCK_HANDLE) { try { clean_leftovers } catch {}; unlock }
    help_lines
    pause
    exit 1
}

$cmd = $Command
if (-not $cmd) {
    # 装到一半被打断的，再运行一次要接着装，不能直接进工具箱（桌面图标还没放呢）
    if ((setup_done) -and (Test-Path -LiteralPath $SELF)) { $cmd = 'menu'; install_self } else { $cmd = 'install' }
}
switch ($cmd) {
    'install' { cmd_install }
    'start' { detect_system; cmd_start }
    'menu' { detect_system; cmd_menu }
    'update' { cmd_update; pause }
    'backup' { cmd_backup }
    'import' { offer_import 'menu' }
    'restore' { cmd_restore }
    'doctor' { cmd_doctor }
    'rollback' { cmd_rollback }
    'repair' { cmd_repair }
    'uninstall' { cmd_uninstall }
    'cardsmith' { cmd_cardsmith }
    'version' { Write-Output $EST_VERSION }
    default { usage; exit 2 }
}
# 最后一行别动：自更新靠它判断文件有没有下完
# end of easy-st.ps1
