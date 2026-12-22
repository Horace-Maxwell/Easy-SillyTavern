# 把一份真实安装从头走到尾：安装、启动、隐私、备份恢复、接着装、更新、卸载。
# 全部装在临时文件夹里，不碰这台电脑上已有的安装。
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\smoke.ps1
#
# 文件夹名字故意带中文和空格，能测出路径没加引号的问题。
# 这个文件也要存成带 BOM 的 UTF-8，不然 5.1 读不对中文。
# 判断结果看退出码和留下的文件，不看输出的文字：子进程的中文输出经过控制台代码页，靠不住。

$ErrorActionPreference = 'Continue'
$script = (Resolve-Path "$PSScriptRoot\..\windows\easy-st.ps1").Path
$work = Join-Path $env:TEMP ('est-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void][IO.Directory]::CreateDirectory($work)

$env:USERPROFILE = "$work\home"
$env:EST_HOME = "$work\home\酒馆 测试"
$env:EST_DESKTOP = "$work\home\Desktop"
$env:EST_PROGRAMS = "$work\home\Programs"
$env:EST_LANG = 'zh'
$env:EST_YES = '1'
$env:EST_NO_START = '1'
$env:EST_NO_BROWSER = '1'
[void][IO.Directory]::CreateDirectory($env:EST_DESKTOP)
[void][IO.Directory]::CreateDirectory($env:EST_PROGRAMS)

$script:fails = 0
function pass([string]$what) { Write-Host "ok    $what" }
function fail([string]$what) { Write-Host "FAIL  $what"; $script:fails++ }
function check([string]$what, [bool]$good) { if ($good) { pass $what } else { fail $what } }

# 跑一条工具箱命令，输出写进文件，返回退出码。超过 limit 秒还没结束算失败，返回 -1
function run([string]$name, [string[]]$arguments, [int]$limit = 600) {
    $list = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$script`"") + $arguments
    $p = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList $list `
        -RedirectStandardOutput "$work\$name.log" -RedirectStandardError "$work\$name.err"
    # 先取一次 Handle，不然 5.1 拿不到 ExitCode
    [void]$p.Handle
    if (-not $p.WaitForExit($limit * 1000)) {
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        return -1
    }
    $p.ExitCode
}

function version_of([string]$dir) {
    if ([IO.File]::ReadAllText("$dir\package.json") -match '"version":\s*"([^"]+)"') { $Matches[1] } else { '' }
}

function http_code([string]$url) {
    try { [int](Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5).StatusCode } catch { 0 }
}

$started = $null
$mock = $null
try {
    # ------------------------------------------------------------ 安装 ---
    $code = run 'install' @('install')
    if ($code -ne 0 -or -not (Test-Path -LiteralPath "$env:EST_HOME\app\server.js")) {
        Get-Content -LiteralPath "$work\install.log" -Encoding UTF8 -Tail 40
        fail '安装'
        exit 1
    }
    pass '安装'
    $config = "$env:EST_HOME\config.yaml"
    check '酒馆日志级别不是 DEBUG' ([IO.File]::ReadAllText($config) -match '(?m)^  minLogLevel: 2')
    check '桌面快捷方式' (Test-Path -LiteralPath "$env:EST_DESKTOP\酒馆 SillyTavern.lnk")
    check '安装文件夹里也有一份' (Test-Path -LiteralPath "$env:EST_HOME\酒馆工具箱.lnk")
    $programs = $env:EST_PROGRAMS
    check '开始菜单快捷方式' (Test-Path -LiteralPath "$programs\酒馆 SillyTavern.lnk")

    # -------------------------------------------------------- 启动 ---
    # 模拟 v0.1.0 留下的状态：DEBUG 级别，旧记录里有聊天内容
    $text = [IO.File]::ReadAllText($config) -replace '(?m)^  minLogLevel: 2', '  minLogLevel: 0'
    [IO.File]::WriteAllText($config, $text)
    [void][IO.Directory]::CreateDirectory("$env:EST_HOME\logs")
    [IO.File]::WriteAllText("$env:EST_HOME\logs\st-20200101-000000.log", 'OLD_PRIVATE_CHAT')

    $started = Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$script`"", 'start')
    $port = 0
    # 第一次启动要编译前端，机器忙的时候能到几分钟；好了就立刻往下走
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while (-not $port -and $clock.Elapsed.TotalSeconds -lt 420) {
        foreach ($p in 8000..8019) {
            if ((http_code "http://127.0.0.1:$p/") -eq 200) { $port = $p; break }
        }
        Start-Sleep -Seconds 1
    }
    if (-not $port) {
        Get-ChildItem -LiteralPath "$env:EST_HOME\logs" -Filter 'st-*.log' | Sort-Object LastWriteTime | Select-Object -Last 1 | Get-Content -Tail 30 -Encoding UTF8
        fail '启动后网页打得开'
        exit 1
    }
    pass "启动后网页打得开（端口 ${port}）"
    # 没认出来的话会再开一份，一直不退出
    check '重复启动不会开第二份' ((run 'again' @('start') 60) -eq 0)
    # 酒馆开着的时候，会动程序和数据的命令都要拒绝
    foreach ($c in 'update', 'restore', 'import', 'rollback', 'repair', 'uninstall') {
        check "酒馆开着时不让 $c" ((run "running-$c" @($c) 120) -eq 1)
    }
    check '旧版 DEBUG 配置被改掉' ([IO.File]::ReadAllText($config) -match '(?m)^  minLogLevel: 2')
    check '旧记录里的聊天内容被清掉' (-not (Select-String -Path "$env:EST_HOME\logs\*.log" -Pattern 'OLD_PRIVATE_CHAT' -Quiet))

    # -------------------------------------------------------- 隐私 ---
    # 发一句真的聊天给一个假的 AI 接口，确认它进不了运行记录和诊断报告
    $node = "$env:EST_HOME\runtime\node\node.exe"
    $mockJs = "$work\mock.js"
    [IO.File]::WriteAllText($mockJs, @'
require('http').createServer((q, r) => {
    q.resume();
    q.on('end', () => {
        r.setHeader('content-type', 'application/json');
        r.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: 'm',
            choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'MOCK_REPLY' } }] }));
    });
}).listen(9911, '127.0.0.1');
'@)
    $mock = Start-Process $node -PassThru -WindowStyle Hidden -ArgumentList "`"$mockJs`""
    Start-Sleep -Seconds 1
    $session = $null
    $token = (Invoke-RestMethod -Uri "http://127.0.0.1:$port/csrf-token" -SessionVariable session -UseBasicParsing).token
    $body = '{"chat_completion_source":"custom","custom_url":"http://127.0.0.1:9911/v1","model":"m","stream":false,"messages":[{"role":"user","content":"PRIVATE_CHAT_MARKER"}]}'
    $reply = ''
    try {
        $reply = (Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/backends/chat-completions/generate" -Method Post -WebSession $session `
            -Headers @{ 'X-CSRF-Token' = $token } -ContentType 'application/json' -Body $body -UseBasicParsing).Content
    } catch {}
    check '聊天请求真的发出去了' ($reply -match 'MOCK_REPLY')
    Start-Sleep -Seconds 1
    check '聊天内容不进运行记录' (-not (Select-String -Path "$env:EST_HOME\logs\*.log" -Pattern 'PRIVATE_CHAT_MARKER' -Quiet))

    $portProc = (Get-NetTCPConnection -State Listen -LocalPort $port).OwningProcess | Select-Object -First 1
    Stop-Process -Id $portProc -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    Stop-Process -Id $mock.Id -Force -ErrorAction SilentlyContinue
    $mock = $null

    check '诊断能跑完' ((run 'doctor' @('doctor')) -eq 0)
    $report = @(Get-ChildItem -LiteralPath $env:EST_DESKTOP -Filter '酒馆诊断报告-*.txt') | Select-Object -First 1
    check '诊断报告生成了' ([bool]$report)
    if ($report) { check '诊断报告里没有聊天内容' (-not (Select-String -LiteralPath $report.FullName -Pattern 'PRIVATE_CHAT_MARKER' -Quiet)) }

    # ---------------------------------------------------- 备份恢复 ---
    $chat = "$env:EST_HOME\data\default-user\chats\alice\a.jsonl"
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $chat))
    [IO.File]::WriteAllText($chat, '{"mes":"keep me"}')
    check '备份能跑完' ((run 'backup' @('backup')) -eq 0)
    Remove-Item -LiteralPath $chat -Force
    $env:EST_ANSWERS = '1'
    [void](run 'restore' @('restore'))
    $env:EST_ANSWERS = ''
    check '从备份恢复' (Test-Path -LiteralPath $chat)
    check '恢复前的数据另存了一份' (@(Get-ChildItem -LiteralPath "$env:EST_HOME\backups" -Filter 'before-*.zip').Count -eq 1)
    check '不留没做完的备份' (@(Get-ChildItem -LiteralPath "$env:EST_HOME\backups" -Filter '*.part').Count -eq 0)

    # 从别的酒馆导入：用户文件夹里放一份假的老酒馆
    $old = "$env:USERPROFILE\SillyTavern\data\default-user\chats\bob"
    [void][IO.Directory]::CreateDirectory($old)
    [IO.File]::WriteAllText("$old\b.jsonl", '{"mes":"from the old one"}')
    $env:EST_ANSWERS = '1'
    check '导入能跑完' ((run 'import' @('import')) -eq 0)
    $env:EST_ANSWERS = ''
    check '导入了别的酒馆的聊天' (Test-Path -LiteralPath "$env:EST_HOME\data\default-user\chats\bob\b.jsonl")
    check '原来的聊天还在，那边的也没动' ((Test-Path -LiteralPath $chat) -and (Test-Path -LiteralPath "$old\b.jsonl"))

    # ------------------------------------------- 接着装、更新 ---
    # 模拟装到一半被打断：程序都在，但最后一步没走完。这时再运行要接着装，不能进工具箱
    $state = "$env:EST_HOME\state.env"
    $kept = @([IO.File]::ReadAllLines($state) | Where-Object { $_ -notmatch '^(SETUP|SHORTCUTS)=' })
    [IO.File]::WriteAllLines($state, [string[]]$kept)
    # 进工具箱的话没人按键会一直等着，所以这里也能看出走的是哪条路
    check '被打断后再运行会接着装' ((run 'resume' @() 300) -eq 0)
    check '走完后记下了' ([IO.File]::ReadAllText($state) -match '(?m)^SETUP=done')

    check '检查更新' ((run 'update' @('update')) -eq 0)

    # 工具箱 10：装写卡助手 Cardsmith（从 GitHub 下载，要等它的仓库公开以后才过得了）
    $csExt = "$env:EST_HOME\data\default-user\extensions\SillyTavern-Cardsmith"
    check '写卡助手是装酒馆时一起装好的，更新后还在' (Test-Path -LiteralPath "$csExt\manifest.json")
    Remove-Item -LiteralPath $csExt -Recurse -Force
    # 真的换一次版本：把现在这份的版本号改旧，更新就会重新下载。用户装在程序文件夹里的扩展和插件要跟着走
    $app = "$env:EST_HOME\app"
    $latest = version_of $app
    [IO.File]::WriteAllText("$app\package.json", [IO.File]::ReadAllText("$app\package.json").Replace("`"version`": `"$latest`"", '"version": "1.0.0"'))
    $shared = "$app\public\scripts\extensions\third-party\my-extension"
    foreach ($d in $shared, "$app\plugins\my-plugin") { [void][IO.Directory]::CreateDirectory($d) }
    [IO.File]::WriteAllText("$shared\manifest.json", '{}')
    [IO.File]::WriteAllText("$app\plugins\my-plugin\index.js", '//')
    check '换版本的更新能跑完' ((run 'update2' @('update')) -eq 0)
    check '更新换上了新版本' ((version_of $app) -eq $latest)
    check '更新前自动备份了' (@(Get-ChildItem -LiteralPath "$env:EST_HOME\backups" -Filter 'auto-*.zip').Count -ge 1)
    check '更新后给所有用户装的扩展还在' (Test-Path -LiteralPath "$shared\manifest.json")
    check '更新后服务器插件还在' (Test-Path -LiteralPath "$app\plugins\my-plugin\index.js")
    [void](run 'rollback' @('rollback'))
    check '退回上一个版本' ((version_of $app) -eq '1.0.0')
    check '退回后扩展还在' (Test-Path -LiteralPath "$shared\manifest.json")
    [void](run 'rollback2' @('rollback'))
    check '再退一次就回到新版本' ((version_of $app) -eq $latest)
    [void](run 'install2' @('install'))
    check '用户删掉的写卡助手不会自己装回来' (-not (Test-Path -LiteralPath $csExt))
    [void](run 'cardsmith' @('cardsmith'))
    check '装上写卡助手' (Test-Path -LiteralPath "$csExt\manifest.json")
    check '写卡助手的文件齐全' (Test-Path -LiteralPath "$csExt\compat.js")
    [void](run 'cardsmith2' @('cardsmith'))
    check '再装一次就是更新，不留旧文件夹' (-not (Test-Path -LiteralPath "$csExt.old"))
    # 在酒馆里用「Install extension」装的（有 .git）不去覆盖
    New-Item -ItemType Directory -Path "$csExt\.git" -Force | Out-Null
    [void](run 'cardsmith-git' @('cardsmith'))
    check '酒馆里装的写卡助手不去覆盖' ((Get-Content -LiteralPath "$work\cardsmith-git.log" -Raw) -match 'Manage extensions')
    Remove-Item -LiteralPath "$csExt\.git" -Recurse -Force

    # -------------------------------------------- 锁、自动修复 ---
    # 另一个安装还在跑的时候（这里由测试自己占着锁文件冒充），再来一个要被挡住，也不让启动
    $hold = [IO.File]::Open("$env:EST_HOME\.lock", 'Create', 'ReadWrite', 'None')
    check '另一个安装在跑时不让再装' ((run 'locked' @('install') 120) -eq 1)
    check '另一个安装在跑时不让启动' ((run 'locked-start' @('start') 120) -eq 1)
    $hold.Dispose()
    # 锁文件留在那里，但没人占着（窗口被强行关掉、断电），不能挡住以后的安装。下面的修复会用到锁

    # 模拟程序文件被删坏：启动会失败，答一个 y 就应该重新下载修好，聊天记录不动
    Remove-Item -LiteralPath "$env:EST_HOME\app\node_modules\express" -Recurse -Force
    $env:EST_ANSWERS = 'y'
    [void](run 'repair' @('start') 900)
    $env:EST_ANSWERS = ''
    check '程序文件坏了能自己修好' (Test-Path -LiteralPath "$env:EST_HOME\app\node_modules\express\package.json")
    check '修复不动聊天记录' (Test-Path -LiteralPath $chat)
    check '修复后还能退回真正的上一个版本' ((version_of "$app.prev") -eq '1.0.0')
    check '修完锁放开了' (-not (Test-Path -LiteralPath "$env:EST_HOME\.lock"))

    # ------------------------------------------------------------ 卸载 ---
    $env:EST_ANSWERS = 'y y'
    [void](run 'uninstall' @('uninstall'))
    $env:EST_ANSWERS = ''
    check '安装文件夹删掉了' (-not (Test-Path -LiteralPath $env:EST_HOME))
    $backup = @(Get-ChildItem -LiteralPath $env:EST_DESKTOP -Filter '酒馆数据备份-*.zip') | Select-Object -First 1
    check '备份留在桌面' ([bool]$backup)
    if ($backup) {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($backup.FullName)
        check '备份里有聊天记录' (@($zip.Entries | Where-Object { $_.FullName -eq 'data/default-user/chats/alice/a.jsonl' }).Count -eq 1)
        $zip.Dispose()
    }
    check '桌面快捷方式删掉了' (-not (Test-Path -LiteralPath "$env:EST_DESKTOP\酒馆 SillyTavern.lnk"))
    check '开始菜单快捷方式删掉了' (-not (Test-Path -LiteralPath "$programs\酒馆 SillyTavern.lnk"))
} finally {
    if ($mock) { Stop-Process -Id $mock.Id -Force -ErrorAction SilentlyContinue }
    if ($started) { Stop-Process -Id $started.Id -Force -ErrorAction SilentlyContinue }
    # 只关这次测试自己的 node，别的程序的不碰
    Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($work, [StringComparison]::OrdinalIgnoreCase) } |
        Stop-Process -Force -ErrorAction SilentlyContinue
}

Write-Host ''
if ($script:fails -gt 0) {
    foreach ($log in @(Get-ChildItem -LiteralPath $work -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.log', '.err' })) {
        Write-Host "--- $($log.Name)"
        Get-Content -LiteralPath $log.FullName -Encoding UTF8 -Tail 15
    }
}
if ($script:fails -eq 0) {
    Write-Host '全部通过'
} else {
    Write-Host "$($script:fails) 项没通过"
    exit 1
}
