# TRIAL ONLY
$ErrorActionPreference = 'Continue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$t = 'C:\trial'; New-Item -ItemType Directory -Force $t, "$t\dist" | Out-Null
Copy-Item (Get-Command node).Source $t; Copy-Item -Recurse dist/mcp/* "$t\dist"; Copy-Item trial/docs.mjs $t
Copy-Item (Get-ChildItem public/templates/slide/*.pptx | Select-Object -First 1).FullName "$t\t.pptx"
$run = { param($docs, $mode) & "$t\node.exe" "$t\docs.mjs" "$t\dist\cli.cjs" "$t\t.pptx" $docs $mode 2>&1 }
"== usual"; & $run ([Environment]::GetFolderPath('MyDocuments'))
$k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'; $old = (Get-Item $k).GetValue('Personal', $null, 'DoNotExpandEnvironmentNames')
"== moved to OneDrive"; $od = "$env:USERPROFILE\OneDrive - 会社\ドキュメント"; New-Item -ItemType Directory -Force $od | Out-Null
Set-ItemProperty $k Personal '%USERPROFILE%\OneDrive - 会社\ドキュメント' -Type ExpandString; & $run $od
"== moved, and the folder is gone"; Set-ItemProperty $k Personal 'Z:\なし\ドキュメント' -Type ExpandString; & $run "$env:USERPROFILE\Documents"
"== not allowed to write"; $ro = "$env:USERPROFILE\読み取り専用"; New-Item -ItemType Directory -Force "$ro\SlideCraft" | Out-Null; Set-ItemProperty $k Personal $ro -Type ExpandString
icacls "$ro\SlideCraft" /deny "$($env:USERNAME):(OI)(CI)(W)" | Out-Null; & $run $ro refused; icacls "$ro\SlideCraft" /remove:d $env:USERNAME | Out-Null
Set-ItemProperty $k Personal $old -Type ExpandString
"== Japanese user name"; $n = '山田 太郎'; $pw = ConvertTo-SecureString ("Aa1!" + [guid]::NewGuid()) -AsPlainText -Force
New-LocalUser $n -Password $pw | Out-Null; Add-LocalGroupMember Administrators $n; icacls $t /grant "Everyone:(OI)(CI)F" /T | Out-Null
@"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
`$p = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\`$([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)").ProfileImagePath
`$env:USERPROFILE = `$p; `$env:LOCALAPPDATA = "`$p\AppData\Local"; `$env:APPDATA = "`$p\AppData\Roaming"; `$env:TEMP = `$env:TMP = "`$p\AppData\Local\Temp"
"profile: `$env:USERPROFILE" | Out-File $t\user.txt -Encoding utf8
& $t\node.exe $t\docs.mjs $t\dist\cli.cjs $t\t.pptx ([Environment]::GetFolderPath('MyDocuments')) 2>&1 | Out-File $t\user.txt -Encoding utf8 -Append
"@ | Out-File "$t\user.ps1" -Encoding utf8BOM
$p = Start-Process powershell.exe -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"$t\user.ps1" -Credential (New-Object PSCredential $n, $pw) -LoadUserProfile -WorkingDirectory $t -PassThru
if (-not $p.WaitForExit(180000)) { "timed out"; $p.Kill() }; Get-Content "$t\user.txt" -Encoding utf8
"exit: $($p.ExitCode)"
exit 0
