# TRIAL ONLY
$ErrorActionPreference = 'Continue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$t = 'C:\trial'; New-Item -ItemType Directory -Force $t, "$t\dist" | Out-Null
Copy-Item (Get-Command node).Source $t; Copy-Item -Recurse dist/mcp/* "$t\dist"; Copy-Item trial/docs.mjs $t
Copy-Item (Get-ChildItem public/templates/slide/*.pptx | Select-Object -First 1).FullName "$t\t.pptx"
$run = { param($docs, $mode) & "$t\node.exe" "$t\docs.mjs" "$t\dist\cli.cjs" "$t\t.pptx" $docs $mode 2>&1 }
"== Japanese user name"; $n = '山田 太郎'; $pw = ConvertTo-SecureString ("Aa1!" + [guid]::NewGuid()) -AsPlainText -Force
New-LocalUser $n -Password $pw | Out-Null; Add-LocalGroupMember Administrators $n; icacls $t /grant "Everyone:(OI)(CI)F" /T | Out-Null
@"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
`$p = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\`$([Security.Principal.WindowsIdentity]::GetCurrent().User.Value)").ProfileImagePath
`$env:USERPROFILE = `$p; `$env:LOCALAPPDATA = "`$p\AppData\Local"; `$env:APPDATA = "`$p\AppData\Roaming"; `$env:TEMP = `$env:TMP = "`$p\AppData\Local\Temp"
"profile: `$env:USERPROFILE" | Out-File $t\user.txt -Encoding utf8
"asked: [`$([Environment]::GetFolderPath('MyDocuments'))]" | Out-File $t\user.txt -Encoding utf8 -Append
& $t\node.exe $t\docs.mjs $t\dist\cli.cjs $t\t.pptx "`$p\Documents" 2>&1 | Out-File $t\user.txt -Encoding utf8 -Append
"asked again: [`$([Environment]::GetFolderPath('MyDocuments'))]" | Out-File $t\user.txt -Encoding utf8 -Append
& $t\node.exe $t\docs.mjs $t\dist\cli.cjs $t\t.pptx "`$p\Documents" 2>&1 | Out-File $t\user.txt -Encoding utf8 -Append
"@ | Out-File "$t\user.ps1" -Encoding utf8BOM
$p = Start-Process powershell.exe -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"$t\user.ps1" -Credential (New-Object PSCredential $n, $pw) -LoadUserProfile -WorkingDirectory $t -PassThru
if (-not $p.WaitForExit(180000)) { "timed out"; $p.Kill() }; Get-Content "$t\user.txt" -Encoding utf8
"exit: $($p.ExitCode)"
exit 0
