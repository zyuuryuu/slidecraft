; slidecraft-mcp-path.nsh — Tauri NSIS installer hooks (bundle.windows.nsis.installerHooks in
; tauri.bundle.conf.json). Compiled into Alledito_<ver>_x64-setup.exe by `tauri build` on Windows.
;
; WHY: put the install dir — where alledito-mcp.cmd, node.exe and cli.cjs live, flat — on the USER
; PATH, so an upstream agent registers the bundled MCP server with ONE word, exactly like the macOS
; Homebrew cask does (#519 / ADR-0022 / ADR-0038 D5):
;
;   claude mcp add alledito -- alledito-mcp
;
; It also lets the bundled node.exe be replaced while an AI app is using it (#1038, see
; NSIS_HOOK_PREINSTALL below), makes Explorer show the new version's icons (see NSIS_HOOK_POSTINSTALL), and
; takes over an install made under the app's former name, SlideCraft (ADR-0055, see SLIDECRAFT_FORMER_*).
; Tauri accepts one hooks file, so all of it lives here.
;
; Contract (the #519 invariants):
;   * USER scope only: HKCU\Environment\Path. Never HKLM — no admin needed (Tauri's default NSIS mode
;     is currentUser → %LOCALAPPDATA%\Alledito). Even in a perMachine build this edits the installing
;     user's own PATH, never the machine PATH.
;   * Reversible: NSIS_HOOK_PREUNINSTALL removes exactly the entry we added. (PRE, not POST: Tauri's
;     template deletes the files right after this hook, while $INSTDIR is still the install dir.)
;   * Never silent: every step is DetailPrint-ed into the installer's details pane; a refusal pops a
;     MessageBox, always with a /SD default so silent/passive runs (incl. the in-app updater) never hang.
;   * Fail-safe, not lossy: NSIS string registers hold NSIS_MAX_STRLEN chars (1024 in the stock
;     NSIS 3.11 build Tauri downloads). ReadRegStr would silently TRUNCATE a longer PATH and we would
;     then write the truncated value back — corrupting the user's PATH. So if the current PATH (plus
;     our entry) does not fit, we refuse to touch PATH and tell the user how to add it by hand.
;   * Idempotent: the entry is stripped before it is appended, so reinstall / update / repair never
;     duplicates it. The strip is an exact-string match: we only ever remove what we ourselves wrote.
;
; Provided by the Tauri template that !includes this file: MUI2 (→ WinMessages: ${HWND_BROADCAST},
; ${WM_WININICHANGE}), LogicLib, WordFunc.nsh (${WordReplace} — an artificial function, usable in both
; the installer and the uninstaller), StrFunc.nsh.
;
; Content-pinned by tests/mcp-launcher-win-linux.test.ts (this file cannot be compiled on Linux CI).

!ifndef NSIS_MAX_STRLEN
  !define NSIS_MAX_STRLEN 1024 ; makensis predefines this; the fallback is the stock-build value
!endif
; Largest PATH we can round-trip without truncation: the register limit minus the ";" we add and NUL.
!define /math SLIDECRAFT_PATH_BUDGET ${NSIS_MAX_STRLEN} - 2

; Tell running shells / Explorer that the environment changed, so NEW terminals see PATH at once
; (no logoff). Existing terminals keep their old environment — that is normal Windows behaviour.
!macro SLIDECRAFT_BROADCAST_ENVIRONMENT
  SendMessage ${HWND_BROADCAST} ${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=5000
!macroend

; Remove every exact occurrence of the entry in $R9 from the ";"-separated PATH in $R0 (in place).
; Technique: wrap in ";" so first/last/only entries all look like ";<entry>;", replace ALL ("+") such
; words with a single ";", then unwrap. Uses $R1 as scratch.
!macro SLIDECRAFT_PATH_STRIP_ENTRY
  StrCpy $R0 ";$R0;"
  ${WordReplace} $R0 ";$R9;" ";" "+" $R0
  StrCpy $R1 $R0 1
  ${If} $R1 == ";"
    StrCpy $R0 $R0 "" 1
  ${EndIf}
  StrCpy $R1 $R0 1 -1
  ${If} $R1 == ";"
    StrCpy $R0 $R0 -1
  ${EndIf}
!macroend

; Remove the node.exe copies an earlier install set aside (see NSIS_HOOK_PREINSTALL). One that an AI app is
; still running cannot be deleted and simply stays until the next install or uninstall.
!macro SLIDECRAFT_DELETE_OLD_NODES
  Delete "$INSTDIR\node.exe.old*"
  ClearErrors
!macroend

; ── Taking over an install made under the former name "SlideCraft" (0.6.0 and the 0.7.0 test builds, ADR-0055).
;    Tauri derives the uninstall key, the default folder and the shortcuts from productName, so without this
;    the renamed app would land NEXT TO the old one. We install into the folder the old one is in: AI apps
;    hold absolute paths into it (…\SlideCraft\node.exe) and keep working. Then the old uninstall entry and
;    shortcuts go. Settings live under the identifier com.slidecraft.desktop, which did not change.
!define SLIDECRAFT_FORMER_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SlideCraft"
!define SLIDECRAFT_FORMER_MANUPRODUCTKEY "Software\The SlideCraft Authors\SlideCraft"
!define SLIDECRAFT_NEW_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Alledito"

; $R8 = the folder of the install under the former name, "" if there is none (InstallLocation is stored quoted).
!macro SLIDECRAFT_FORMER_READ_DIR
  ClearErrors
  ReadRegStr $R8 HKCU "${SLIDECRAFT_FORMER_UNINSTKEY}" "InstallLocation"
  StrCpy $R7 $R8 1
  ${If} $R7 == '"'
    StrCpy $R8 $R8 -1 1
  ${EndIf}
  ${If} $R8 != ""
  ${AndIfNot} ${FileExists} "$R8\uninstall.exe"
    StrCpy $R8 "" ; a leftover registry entry without an install behind it
  ${EndIf}
  ClearErrors
!macroend

; Only while $INSTDIR is still the untouched default: a folder given with /D= or an existing Alledito install wins.
!macro SLIDECRAFT_FORMER_USE_DIR
  ReadRegStr $R7 HKCU "${SLIDECRAFT_NEW_UNINSTKEY}" "UninstallString"
  ${If} $R7 == ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\Alledito"
    !insertmacro SLIDECRAFT_FORMER_READ_DIR
    ${If} $R8 != ""
      StrCpy $INSTDIR $R8
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

; With a window (normal and passive runs) this happens before the first page, so the folder page shows the real
; folder and the user can still change it. MUI2 calls this function at the end of .onGUIInit.
!define MUI_CUSTOMFUNCTION_GUIINIT SlidecraftFormerGuiInit
Function SlidecraftFormerGuiInit
  !insertmacro SLIDECRAFT_FORMER_USE_DIR
FunctionEnd

; Our old shortcut becomes the new one (keeping its place), or goes if the new one is already there.
; IsShortcutTarget is Tauri's (it uses $0-$3 and pushes 1 when the shortcut opens the given file).
!macro SLIDECRAFT_FORMER_SHORTCUT DIR
  ${If} ${FileExists} "${DIR}\SlideCraft.lnk"
    !insertmacro IsShortcutTarget "${DIR}\SlideCraft.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $R7
    ${If} $R7 = 1
      ${If} ${FileExists} "${DIR}\Alledito.lnk"
        Delete "${DIR}\SlideCraft.lnk"
      ${Else}
        Rename "${DIR}\SlideCraft.lnk" "${DIR}\Alledito.lnk"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; After the copy, and only when we replaced the files of that install: a SlideCraft in another folder (the user
; chose a new folder) stays complete, with its own uninstall entry.
!macro SLIDECRAFT_FORMER_CLEAN_UP
  !insertmacro SLIDECRAFT_FORMER_READ_DIR
  ${If} $R8 != ""
  ${AndIf} $R8 == $INSTDIR
    DetailPrint "SlideCraft is now called Alledito: replacing its entry in the app list and its shortcuts"
    !insertmacro SLIDECRAFT_FORMER_SHORTCUT "$SMPROGRAMS"
    !insertmacro SLIDECRAFT_FORMER_SHORTCUT "$DESKTOP"
    DeleteRegKey HKCU "${SLIDECRAFT_FORMER_UNINSTKEY}"
    DeleteRegValue HKCU "${SLIDECRAFT_FORMER_MANUPRODUCTKEY}" ""
    DeleteRegValue HKCU "${SLIDECRAFT_FORMER_MANUPRODUCTKEY}" "Installer Language"
    DeleteRegKey /ifempty HKCU "${SLIDECRAFT_FORMER_MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "Software\The SlideCraft Authors"
  ${EndIf}
  ClearErrors
!macroend

; ── Before the files are copied: make sure node.exe can be overwritten (#1038).
;    An AI app keeps the bundled MCP server — our node.exe — running for as long as the AI app is open, and
;    Windows refuses to overwrite a running .exe. The installer then stopped at "Error opening file for
;    writing: node.exe" with the new app and the old node.exe side by side. Windows does allow RENAMING a
;    running .exe, so the one in use steps aside under a free name and the AI app keeps working with it.
;    A copy goes straight back to node.exe: the user can still cancel after this hook (Tauri asks to close a
;    running Alledito next), and a cancelled install must leave a working node.exe behind.
;    If any step fails, node.exe is back where it was and the installer reports the error as before.
!macro NSIS_HOOK_PREINSTALL
  ${If} ${Silent} ; no window, so SlidecraftFormerGuiInit did not run
    !insertmacro SLIDECRAFT_FORMER_USE_DIR
    SetOutPath $INSTDIR ; the template set it before this hook
  ${EndIf}
  !insertmacro SLIDECRAFT_DELETE_OLD_NODES
  ${If} ${FileExists} "$INSTDIR\node.exe"
    ClearErrors
    FileOpen $R0 "$INSTDIR\node.exe" a ; opens for writing without changing the file: fails while it is running
    ${If} ${Errors}
      StrCpy $R1 1
      ${While} ${FileExists} "$INSTDIR\node.exe.old$R1"
        IntOp $R1 $R1 + 1
      ${EndWhile}
      ClearErrors
      Rename "$INSTDIR\node.exe" "$INSTDIR\node.exe.old$R1"
      ${IfNot} ${Errors}
        DetailPrint "MCP server: node.exe is in use, so it was set aside as node.exe.old$R1. Restart your AI app to use the new version."
        CopyFiles /SILENT "$INSTDIR\node.exe.old$R1" "$INSTDIR\node.exe"
        ${If} ${Errors}
          Delete "$INSTDIR\node.exe"
          Rename "$INSTDIR\node.exe.old$R1" "$INSTDIR\node.exe"
        ${EndIf}
      ${EndIf}
    ${Else}
      FileClose $R0
    ${EndIf}
    ClearErrors
  ${EndIf}
!macroend

; ── Install: runs after the main exe, resources (alledito-mcp.cmd, cli.cjs) and sidecars (node.exe)
;    have been copied into $INSTDIR, and after the uninstaller + registry entries were written.
!macro NSIS_HOOK_POSTINSTALL
  !insertmacro SLIDECRAFT_FORMER_CLEAN_UP

  ; Tauri's template replaces the .exe and registers .scft without telling Explorer, which may then keep the
  ; previous version's icon. SHCNE_ASSOCCHANGED (SHCNF_IDLIST, no items) makes it read icons and file types again.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  StrCpy $R9 "$INSTDIR"
  DetailPrint "MCP launcher: adding $R9 to the user PATH (so `alledito-mcp` is a command)"
  ClearErrors
  ReadRegStr $R0 HKCU "Environment" "Path"
  ${If} ${Errors}
    StrCpy $R0 "" ; no user PATH value yet — we will create it
  ${EndIf}
  StrLen $R1 $R0
  StrLen $R2 $R9
  IntOp $R2 $R2 + $R1
  IntOp $R2 $R2 + 1 ; the ";" separator we may add (counted even when PATH already ends with ";" — conservative)
  ${If} $R1 >= ${SLIDECRAFT_PATH_BUDGET}
  ${OrIf} $R2 > ${SLIDECRAFT_PATH_BUDGET}
    ; Either ReadRegStr may already have truncated the value, or appending would overflow. Do no harm.
    DetailPrint "MCP launcher: user PATH is too long ($R1 chars) for this installer to edit safely — left unchanged"
    MessageBox MB_ICONEXCLAMATION|MB_OK "Alledito could not add its MCP launcher folder to your PATH: your user PATH is longer ($R1 characters) than this installer can edit safely, so it was left untouched.$\r$\n$\r$\nTo register the MCP server anyway, add this folder to your user PATH by hand and reopen your terminal:$\r$\n$R9$\r$\n$\r$\n(Settings > System > About > Advanced system settings > Environment Variables > User variables > Path)" /SD IDOK
  ${Else}
    !insertmacro SLIDECRAFT_PATH_STRIP_ENTRY
    ${If} $R0 == ""
      StrCpy $R0 "$R9"
    ${Else}
      ; A user PATH that already ends with ";" (common: Windows itself leaves one) must not get a second
      ; one, or an EMPTY entry appears between them — cmd.exe searches the current directory for an empty
      ; PATH entry (#539). Uninstall then drops that trailing ";" (1 byte, same as the MSI); the strip
      ; above still keeps a trailing ";" when WE did not consume it, so re-install stays idempotent.
      StrCpy $R1 $R0 1 -1
      ${If} $R1 == ";"
        StrCpy $R0 "$R0$R9"
      ${Else}
        StrCpy $R0 "$R0;$R9"
      ${EndIf}
    ${EndIf}
    ClearErrors
    WriteRegExpandStr HKCU "Environment" "Path" "$R0"
    ${If} ${Errors}
      DetailPrint "MCP launcher: could not write the user PATH (registry error) — left unchanged"
      MessageBox MB_ICONEXCLAMATION|MB_OK "Alledito could not update your user PATH (registry write failed). To register the MCP server, add this folder to your user PATH by hand:$\r$\n$R9" /SD IDOK
    ${Else}
      !insertmacro SLIDECRAFT_BROADCAST_ENVIRONMENT
      ; Two lines: the details pane truncates long lines, and the command must stay readable to the end (#539).
      DetailPrint "MCP launcher: user PATH updated. Open a NEW terminal and register the MCP server with:"
      DetailPrint "claude mcp add alledito -- alledito-mcp"
    ${EndIf}
  ${EndIf}
!macroend

; ── Uninstall: runs BEFORE Tauri's template deletes the files, with $INSTDIR = the install dir.
!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro SLIDECRAFT_DELETE_OLD_NODES ; the template removes $INSTDIR only when it is empty
  StrCpy $R9 "$INSTDIR"
  DetailPrint "MCP launcher: removing $R9 from the user PATH"
  ClearErrors
  ReadRegStr $R0 HKCU "Environment" "Path"
  ${If} ${Errors}
    DetailPrint "MCP launcher: no user PATH value — nothing to remove"
  ${Else}
    StrLen $R1 $R0
    ${If} $R1 >= ${SLIDECRAFT_PATH_BUDGET}
      ; The value may have been truncated by ReadRegStr; writing it back would corrupt PATH. Do no harm.
      DetailPrint "MCP launcher: user PATH is too long ($R1 chars) to edit safely — left unchanged"
      MessageBox MB_ICONEXCLAMATION|MB_OK "Alledito could not remove its folder from your user PATH: the PATH is longer ($R1 characters) than this uninstaller can edit safely, so it was left untouched. You can remove this entry by hand:$\r$\n$R9" /SD IDOK
    ${Else}
      StrCpy $R2 "$R0" ; remember the original to detect 'nothing to do'
      !insertmacro SLIDECRAFT_PATH_STRIP_ENTRY
      ${If} $R0 == $R2
        DetailPrint "MCP launcher: $R9 was not on the user PATH — nothing to remove"
      ${ElseIf} $R0 == ""
        DeleteRegValue HKCU "Environment" "Path" ; it held only our entry (we created it) — leave no empty value
        !insertmacro SLIDECRAFT_BROADCAST_ENVIRONMENT
        DetailPrint "MCP launcher: removed from the user PATH (the value held only this entry and was deleted)"
      ${Else}
        WriteRegExpandStr HKCU "Environment" "Path" "$R0"
        !insertmacro SLIDECRAFT_BROADCAST_ENVIRONMENT
        DetailPrint "MCP launcher: removed from the user PATH"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
