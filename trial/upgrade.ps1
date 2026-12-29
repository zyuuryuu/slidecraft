# Installs over the versions people have, on a clean Windows runner. $args[0] = a scenario name.
param([string]$Scenario, [string]$Old, [string]$New, [string]$NewArgs = '/S', [string]$Server = 'yes')
$ErrorActionPreference = 'Stop'
$script:bad = 0
function Check($what, $ok) { if ($ok) { "ok    $what" } else { "FAIL  $what"; $script:bad++ } }
function Run-Setup($file, $a) {
  if ($file -like '*.msi') { $p = Start-Process msiexec -ArgumentList "/i `"$file`" /qn /l*v `"$env:RUNNER_TEMP\msi.log`"" -Wait -PassThru }
  else { $p = Start-Process $file -ArgumentList $a -PassThru; if (-not $p.WaitForExit(300000)) { $p.Kill(); "FAIL  timeout"; exit 1 } }
  "RUN $(Split-Path $file -Leaf) $a exit=$($p.ExitCode)"
  if ($p.ExitCode -ne 0) { if ($file -like '*.msi') { Get-Content "$env:RUNNER_TEMP\msi.log" -Tail 80 }; exit 1 }
}
function Entries { @(Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*, HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'SlideCraft|Alledito' }) }
function User-Path { @([Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ -match 'SlideCraft|Alledito' }) }
function Links { @(Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu", "$env:ProgramData\Microsoft\Windows\Start Menu", ([Environment]::GetFolderPath('Desktop')), ([Environment]::GetFolderPath('CommonDesktopDirectory')) -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'SlideCraft|Alledito' }) }
function Ask($file, $a) { # an MCP client starts the server this way; returns the running process and its answer
  $si = New-Object Diagnostics.ProcessStartInfo $file, $a
  $si.RedirectStandardInput = $true; $si.RedirectStandardOutput = $true; $si.UseShellExecute = $false; $si.CreateNoWindow = $true
  $si.Environment['Path'] = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $p = [Diagnostics.Process]::Start($si)
  $p.StandardInput.WriteLine('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}')
  $t = $p.StandardOutput.ReadLineAsync(); $null = $t.Wait(30000)
  @{ p = $p; info = $(if ($t.IsCompleted -and $t.Result) { ($t.Result | ConvertFrom-Json).result.serverInfo } else { $null }) }
}
function Kill-Tree($p) { taskkill /T /F /PID $p.Id 2>&1 | Out-Null }

"=== $Scenario"
$marks = "$env:APPDATA\com.slidecraft.desktop", "$env:LOCALAPPDATA\com.slidecraft.desktop"
$dir = $null; $running = $null
if ($Old) {
  Run-Setup (Resolve-Path $Old).Path '/S'
  $e = @(Entries); "before: $($e.DisplayName) $($e.DisplayVersion) at $($e.InstallLocation)"
  $dir = @(User-Path)[0].TrimEnd('\')
  # The app has been used: started once, so its settings folders exist.
  $a = Start-Process "$dir\diagram-pipeline-desktop.exe" -PassThru; Start-Sleep 12; Kill-Tree $a; Start-Sleep 3
  $dataBefore = @($marks | Where-Object { Test-Path $_ }); "settings folders: $($dataBefore -join ', ')"
  foreach ($m in $dataBefore) { Set-Content "$m\kept.txt" 'kept' }
  # What Claude Desktop holds: absolute paths into the folder. It keeps the server running during the install.
  $running = Ask "$dir\node.exe" "`"$dir\cli.cjs`""
  Check "the old server runs: $($running.info.name) $($running.info.version)" ($running.info -and -not $running.p.HasExited)
  if ($Server -eq 'no') { Kill-Tree $running.p; Start-Sleep 3; "(the AI app was closed before the install)" }
  "links before: $((Links).FullName -join ' | ')"
}
Run-Setup (Resolve-Path $New).Path $NewArgs
$e = @(Entries); "after: $($e.DisplayName -join ' + ') $($e.DisplayVersion) at $($e.InstallLocation) by $($e.Publisher)"
Check 'one app in the list, called Alledito' ($e.Count -eq 1 -and $e[0].DisplayName -eq 'Alledito')
$path = @(User-Path); Check "one PATH entry: $($path -join ' | ')" ($path.Count -eq 1)
if ($dir) { Check "same folder: $dir" ($path[0].TrimEnd('\') -eq $dir) } else { $dir = $path[0].TrimEnd('\'); Check "new folder is called Alledito: $dir" ($dir -like '*\Alledito') }
$l = @(Links); "links after: $($l.FullName -join ' | ')"
Check 'no shortcut with the former name' (-not ($l | Where-Object Name -match 'SlideCraft'))
$sh = New-Object -ComObject WScript.Shell
$open = @($l | Where-Object Name -eq 'Alledito.lnk'); Check 'a start menu shortcut' (@($open | Where-Object FullName -match 'Start Menu').Count -eq 1)
if ($e[0].UninstallString -notmatch 'msiexec') { foreach ($x in $open) { Check "opens the app: $($x.FullName)" ($sh.CreateShortcut($x.FullName).TargetPath -eq "$dir\diagram-pipeline-desktop.exe") } }
if ($running) {
  foreach ($m in $dataBefore) { Check "settings kept: $m" ((Get-Content "$m\kept.txt") -eq 'kept') }
  if ($New -like '*.msi') { "(running server after the msi: $(if ($running.p.HasExited) { 'closed by Windows Installer' } else { 'still running' }))" } else { Check 'the server that was running is still running' (-not $running.p.HasExited) }
  $r = Ask "$dir\node.exe" "`"$dir\cli.cjs`""; Check "the registered absolute paths start the new server: $($r.info.name)" ($r.info.name -eq 'alledito'); Kill-Tree $r.p
}
foreach ($c in 'slidecraft-mcp', 'alledito-mcp') { $r = Ask 'cmd.exe' "/c $c"; Check "$c answers: $($r.info.name) $($r.info.version)" ($r.info.name -eq 'alledito'); Kill-Tree $r.p }
$cls = (Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\.scft').'(default)'
"scft: $cls -> $((Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$cls\shell\open\command" -ErrorAction SilentlyContinue).'(default)') / $((Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$cls" -ErrorAction SilentlyContinue).'(default)')"
Check '.scft opens the app' ((Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$cls\shell\open\command").'(default)' -like "*diagram-pipeline-desktop.exe*")
$a = Start-Process "$dir\diagram-pipeline-desktop.exe" -PassThru; Start-Sleep 15; $a.Refresh()
Check "the app starts, title: $($a.MainWindowTitle)" (-not $a.HasExited -and $a.MainWindowTitle -like '*Alledito*'); Kill-Tree $a
Get-ItemProperty 'HKCU:\Software\The SlideCraft Authors\SlideCraft' -ErrorAction SilentlyContinue | Out-String
Check 'no registry left from the former name' (-not (Test-Path 'HKCU:\Software\The SlideCraft Authors'))
if ($running) { Kill-Tree $running.p }; Start-Sleep 3

"--- uninstall"
$u = @(Entries)[0]
if ($u.UninstallString -match 'msiexec') { Start-Process msiexec -ArgumentList "/x $($u.PSChildName) /qn" -Wait }
else { Start-Process "$dir\uninstall.exe" -ArgumentList '/S' -Wait; Start-Sleep 15 }
Check 'no entry left' (@(Entries).Count -eq 0)
Check 'no PATH entry left' (@(User-Path).Count -eq 0)
$l = @(Links); Check "no shortcut left $($l.FullName -join ' | ')" ($l.Count -eq 0)
Check "folder gone: $(Get-ChildItem $dir -ErrorAction SilentlyContinue)" (-not (Test-Path $dir))
if ($Old) { foreach ($m in $dataBefore) { Check "settings still there: $m" (Test-Path "$m\kept.txt") } }
foreach ($k in 'HKCU:\Software\Classes\SlideCraft Project', 'HKCU:\Software\Classes\Alledito Project') { Check "gone: $k" (-not (Test-Path $k)) }
foreach ($m in $marks) { Remove-Item $m -Recurse -Force -ErrorAction SilentlyContinue }
"=== $Scenario : $script:bad failed"
exit $script:bad
