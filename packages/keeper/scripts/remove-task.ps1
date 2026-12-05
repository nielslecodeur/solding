# Removes the "Solding-Keeper" scheduled task (current user, no admin needed).
Unregister-ScheduledTask -TaskName "Solding-Keeper" -Confirm:$false
Write-Output "Solding-Keeper removed"
