param(
    [switch]$NoBrowser,
    [switch]$Stop,
    [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskServerPath = Join-Path $taskRoot 'backend\server.js'
# 用相对路径启动：目录可能是 junction/软链接别名（如 D:\aaa开源项目 -> D:\Dev\开源项目），
# 传绝对别名路径时 node 的 import.meta.url 会解析成真实路径，导致 server.js 内的主模块判断失败而静默退出。
$taskServerRelativePath = 'backend\server.js'
$taskIndexPath = Join-Path $taskRoot 'dist\pages\index.html'
# 本地端口改用 8790：8787 被投屏工具 piik 固定占用。生产环境仍由 systemd/nginx 使用 8787，互不影响。
$taskPort = 8790
$taskUrl = 'http://127.0.0.1:' + $taskPort + '/'
$taskStatePath = Join-Path $PSScriptRoot 'server-state.json'
$taskOutputPath = Join-Path $PSScriptRoot 'server-output.log'
$taskErrorPath = Join-Path $PSScriptRoot 'server-error.log'
$taskMutex = [System.Threading.Mutex]::new($false, 'Local\ZZZCalculator_D_LocalLauncher')
$taskLocked = $false

function Resolve-CalculatorNode {
    $taskCandidates = @(
        'C:\Program Files\nodejs\node.exe',
        'D:\Apps\NodeJS\node.exe',
        'D:\app\node\node.exe'
    )
    foreach ($taskCandidate in $taskCandidates) {
        if (Test-Path -LiteralPath $taskCandidate) { return $taskCandidate }
    }
    $taskCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($null -ne $taskCommand -and -not [string]::IsNullOrWhiteSpace($taskCommand.Source)) {
        return $taskCommand.Source
    }
    throw '找不到 node.exe。请先安装 Node.js，或修正 launcher.ps1 中的 node 路径。'
}

function Get-CalculatorHealth {
    try {
        return Invoke-RestMethod -Uri ($taskUrl + 'api/health') -TimeoutSec 2 -UseBasicParsing
    } catch {
        return $null
    }
}

function Get-CalculatorListeners {
    return @(Get-NetTCPConnection -LocalPort $taskPort -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
}

function Get-OwnedCalculatorProcess([int]$taskProcessId) {
    $taskProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $taskProcessId) -ErrorAction SilentlyContinue
    if ($null -eq $taskProcess) { return $null }
    $taskCommandLine = [string]$taskProcess.CommandLine
    $taskMatchesAbsolute = $taskCommandLine.IndexOf($taskServerPath, [StringComparison]::OrdinalIgnoreCase) -ge 0
    $taskMatchesRelative = $taskCommandLine.IndexOf($taskServerRelativePath, [StringComparison]::OrdinalIgnoreCase) -ge 0
    if ($taskProcess.Name -ieq 'node.exe' -and ($taskMatchesAbsolute -or $taskMatchesRelative)) {
        return $taskProcess
    }
    return $null
}

function Show-CalculatorMessage([string]$taskMessage, [bool]$taskIsError = $false) {
    Add-Type -AssemblyName System.Windows.Forms
    $taskIcon = if ($taskIsError) { [System.Windows.Forms.MessageBoxIcon]::Error } else { [System.Windows.Forms.MessageBoxIcon]::Information }
    [System.Windows.Forms.MessageBox]::Show($taskMessage, '绝区零计算器', [System.Windows.Forms.MessageBoxButtons]::OK, $taskIcon) | Out-Null
}

function Open-CalculatorUrl([string]$taskTargetUrl) {
    $taskCmdExe = if ($env:ComSpec) { $env:ComSpec } else { 'C:\Windows\System32\cmd.exe' }
    $taskStartInfo = New-Object System.Diagnostics.ProcessStartInfo
    $taskStartInfo.FileName = $taskCmdExe
    $taskStartInfo.Arguments = '/c start "" "' + $taskTargetUrl + '"'
    $taskStartInfo.UseShellExecute = $false
    $taskStartInfo.CreateNoWindow = $true
    [System.Diagnostics.Process]::Start($taskStartInfo) | Out-Null
}

function Get-CalculatorLogTail([string]$taskLogPath, [int]$taskLines = 12) {
    if (-not (Test-Path -LiteralPath $taskLogPath)) { return '' }
    $taskTail = @(Get-Content -LiteralPath $taskLogPath -Tail $taskLines -ErrorAction SilentlyContinue)
    if ($taskTail.Count -eq 0) { return '' }
    return ($taskTail -join [Environment]::NewLine).Trim()
}

try {
    try {
        $taskLocked = $taskMutex.WaitOne(30000)
    } catch [System.Threading.AbandonedMutexException] {
        $taskLocked = $true
    }
    if (-not $taskLocked) { throw '另一个启动操作仍在进行，请稍后再次打开。' }

    $taskListeners = @(Get-CalculatorListeners)
    if ($Stop) {
        $taskStopped = 0
        foreach ($taskProcessId in $taskListeners) {
            $taskOwned = Get-OwnedCalculatorProcess $taskProcessId
            if ($null -ne $taskOwned) {
                Stop-Process -Id $taskProcessId -Force -ErrorAction Stop
                $taskStopped += 1
            }
        }
        if (Test-Path -LiteralPath $taskStatePath) {
            Remove-Item -LiteralPath $taskStatePath -Force
        }
        if (-not $Quiet) {
            $taskMessage = if ($taskStopped -gt 0) { '本地计算器服务已关闭。' } else { '本地计算器服务当前没有运行。' }
            Show-CalculatorMessage $taskMessage
        }
        Write-Output 'STOPPED'
        exit 0
    }

    foreach ($taskProcessId in $taskListeners) {
        if ($null -eq (Get-OwnedCalculatorProcess $taskProcessId)) {
            throw ('本地端口 ' + $taskPort + ' 已被其他程序占用。请关闭占用该端口的程序，再打开计算器。')
        }
    }

    $taskHealth = Get-CalculatorHealth
    if ($null -eq $taskHealth -or $taskHealth.ok -ne $true -or $taskHealth.service -ne 'zzz_calculator') {
        if ($taskListeners.Count -gt 0) {
            throw '计算器服务已启动但未就绪。可先运行文件夹内的“关闭计算器”，再重新打开。'
        }
        if (-not (Test-Path -LiteralPath $taskIndexPath)) {
            throw '找不到已构建的页面。请在计算器文件夹执行 npm run build:webapp。'
        }
        $taskNodePath = Resolve-CalculatorNode
        $env:PORT = [string]$taskPort
        $env:HOST = '127.0.0.1'
        $env:NODE_ENV = 'development'
        $taskCmdExe = if ($env:ComSpec) { $env:ComSpec } else { 'C:\Windows\System32\cmd.exe' }
        $taskShellArgs = '/c ""' + $taskNodePath + '" "' + $taskServerRelativePath + '" > "' + $taskOutputPath + '" 2> "' + $taskErrorPath + '""'
        $taskStartInfo = New-Object System.Diagnostics.ProcessStartInfo
        $taskStartInfo.FileName = $taskCmdExe
        $taskStartInfo.Arguments = $taskShellArgs
        $taskStartInfo.WorkingDirectory = $taskRoot
        $taskStartInfo.UseShellExecute = $false
        $taskStartInfo.CreateNoWindow = $true
        $taskStartInfo.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
        $taskStarted = [System.Diagnostics.Process]::Start($taskStartInfo)
        [ordered]@{
            processId = $taskStarted.Id
            nodePath = $taskNodePath
            serverPath = $taskServerPath
            url = $taskUrl
            startedAt = [DateTimeOffset]::Now.ToString('o')
        } | ConvertTo-Json | Set-Content -LiteralPath $taskStatePath -Encoding UTF8

        $taskDeadline = [DateTime]::UtcNow.AddSeconds(30)
        do {
            $taskHealth = Get-CalculatorHealth
            if ($null -ne $taskHealth -and $taskHealth.ok -eq $true -and $taskHealth.service -eq 'zzz_calculator') { break }
            $taskStarted.Refresh()
            if ($taskStarted.HasExited) {
                $taskDetails = @(
                    Get-CalculatorLogTail $taskErrorPath
                    Get-CalculatorLogTail $taskOutputPath
                ) | Where-Object { $_ -ne '' }
                $taskDetailText = if ($taskDetails.Count -gt 0) { $taskDetails -join [Environment]::NewLine } else { '（node 未输出错误信息）' }
                throw ('计算器启动失败，退出代码 ' + $taskStarted.ExitCode + '。' + [Environment]::NewLine +
                    'node 路径：' + $taskNodePath + [Environment]::NewLine + $taskDetailText)
            }
            Start-Sleep -Milliseconds 300
        } while ([DateTime]::UtcNow -lt $taskDeadline)
        if ($null -eq $taskHealth -or $taskHealth.ok -ne $true -or $taskHealth.service -ne 'zzz_calculator') {
            $taskDetails = @(
                Get-CalculatorLogTail $taskErrorPath
                Get-CalculatorLogTail $taskOutputPath
            ) | Where-Object { $_ -ne '' }
            $taskDetailText = if ($taskDetails.Count -gt 0) { $taskDetails -join [Environment]::NewLine } else { '' }
            throw ('计算器启动超时。' + [Environment]::NewLine + $taskDetailText)
        }
    }

    if (-not $NoBrowser) { Open-CalculatorUrl $taskUrl }
    Write-Output ('READY ' + $taskUrl)
} catch {
    $_ | Out-String | Add-Content -LiteralPath (Join-Path $PSScriptRoot 'launcher-error.log') -Encoding UTF8
    if ($NoBrowser -or $Quiet) {
        Write-Error $_ -ErrorAction Continue
    } else {
        Show-CalculatorMessage ([string]$_.Exception.Message) $true
    }
    exit 1
} finally {
    if ($taskLocked) { $taskMutex.ReleaseMutex() }
    $taskMutex.Dispose()
}
