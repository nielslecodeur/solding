@echo off
rem Solding keeper: one tick, appended to packages\keeper\logs\tick.log (run by the "Solding-Keeper" scheduled task).
cd /d "%~dp0.."
if not exist logs mkdir logs
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" node_modules\tsx\dist\cli.mjs src\cli.ts tick >> logs\tick.log 2>&1
