; TRIAL ONLY (#120): the shipped hooks plus one step before the files are copied. Windows refuses to overwrite a
; running .exe but allows renaming it, so an AI app keeps its node.exe (renamed) while the new one takes its place.
!include "${__FILEDIR__}\..\src-tauri\windows\slidecraft-mcp-path.nsh"
!macro NSIS_HOOK_PREINSTALL
  Delete "$INSTDIR\node.exe.old"
  ClearErrors
  ${If} ${FileExists} "$INSTDIR\node.exe"
    Rename "$INSTDIR\node.exe" "$INSTDIR\node.exe.old"
  ${EndIf}
  Delete "$INSTDIR\node.exe.old"
  ClearErrors
!macroend
