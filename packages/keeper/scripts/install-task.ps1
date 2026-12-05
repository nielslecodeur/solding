# Registers the "Solding-Keeper" scheduled task for the current user (no admin): runs scripts\run-tick.cmd
# every hour at :07, starting at the next :07. Remove with scripts\remove-task.ps1
# (or: Unregister-ScheduledTask -TaskName Solding-Keeper -Confirm:$false).
$ErrorActionPreference = "Stop"
$cmd = Join-Path $PSScriptRoot "run-tick.cmd"
$workDir = Split-Path -Parent $PSScriptRoot
$now = Get-Date
$start = $now.Date.AddHours($now.Hour).AddMinutes(7)
if ($start -le $now) { $start = $start.AddHours(1) }
# conhost --headless: no console window pops up every hour while the user is logged on.
$action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless cmd.exe /c `"$cmd`"" -WorkingDirectory $workDir
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 30)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$user = "$env:USERDOMAIN\$env:USERNAME"
try {
  # S4U: runs whether or not the user is logged on, without a stored password, and without a console window.
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
  Register-ScheduledTask -TaskName "Solding-Keeper" -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description "Solding keeper tick (create/resolve/redeem pm-AMM funding markets on devnet). Logs: packages\keeper\logs\tick.log" -Force -ErrorAction Stop | Out-Null
  Write-Output "registered (S4U), first run $start"
} catch {
  Write-Output "S4U registration failed ($($_.Exception.Message)); falling back to Interactive (runs only while logged on)"
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName "Solding-Keeper" -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description "Solding keeper tick (create/resolve/redeem pm-AMM funding markets on devnet). Logs: packages\keeper\logs\tick.log" -Force | Out-Null
  Write-Output "registered (Interactive), first run $start"
}
