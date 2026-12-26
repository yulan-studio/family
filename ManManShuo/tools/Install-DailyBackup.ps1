param(
    [Parameter(Mandatory = $true)][string] $Config,
    [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string] $Time = '20:00'
)
$ErrorActionPreference = 'Stop'
$taskName = 'ManManShuo Daily Backup'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    throw '这个备份任务已经存在。可以在 Windows 任务计划程序中查看。'
}
$configPath = (Resolve-Path -LiteralPath $Config).Path
$backupScript = Join-Path $PSScriptRoot 'backup.mjs'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$argument = '"{0}" "{1}"' -f $backupScript, $configPath
$action = New-ScheduledTaskAction -Execute $node -Argument $argument -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.Add([timespan]::Parse($Time)))
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
Write-Output '已设置每日备份。此任务需要这台电脑开机并登录当前账户。'

