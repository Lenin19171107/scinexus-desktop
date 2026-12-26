; SciNexus installer.
;
; People see one window from the first click to the finished app: SciNexusSetup.exe,
; built from build/setup. This script opens it, waits for the chosen folder, installs
; without any pages and reports back. Both sides talk through small UTF-16 files in
; $PLUGINSDIR; build/setup/Install.cs holds the other side. If that window can't be
; shown, the plain pages at the end of this file take over.
;
; electron-builder's install section, shortcuts, updater hooks, uninstaller and silent
; path stay as they are.
;
; Exit codes: 0 installed, 1 cancelled, 2 the old version could not be removed,
; 4 files are missing after copying.

!ifndef BUILD_UNINSTALLER

!include "nsDialogs.nsh"

!ifndef OSE_SETUP_EXE
  !define OSE_SETUP_EXE "${BUILD_RESOURCES_DIR}\setup\bin\SciNexusSetup.exe"
!endif

!define OSE_LEGACY_FOLDER "OpenScience Enhanced"
!define OSE_LEGACY_APP "OpenScience Enhanced.exe"
!define OSE_LEGACY_UNINSTALLER "Uninstall OpenScience Enhanced.exe"

; The setup window uses the same titles, see build/setup/Text.cs.
!define OSE_WINDOW_CHINESE "科研枢纽 安装程序"
!define OSE_WINDOW_ENGLISH "SciNexus Setup"

; Handle of the setup window's process, or "" when it is not in use.
Var oseWindow
; Verified installation folder from the previous OpenScience Enhanced release.
Var oseLegacyFolder

; Input and output: $R0. Always ends in the product's own folder, so that a later
; uninstall never removes unrelated files.
Function OSENormalizeDirectory
  StrCpy $R1 $R0 1
  ${If} $R1 == '"'
  ${OrIf} $R1 == "'"
    StrCpy $R2 $R0 1 -1
    ${If} $R2 == $R1
      StrCpy $R0 $R0 "" 1
      StrCpy $R0 $R0 -1
    ${EndIf}
  ${EndIf}

  oseNormalizeTrim:
    StrCpy $R1 $R0 "" -1
    ${If} $R1 == "\"
    ${OrIf} $R1 == "/"
      StrCpy $R0 $R0 -1
      Goto oseNormalizeTrim
    ${EndIf}

  ${If} $oseLegacyFolder != ""
    StrCmp $R0 $oseLegacyFolder 0 oseNormalizeNotLegacy
    Return
    oseNormalizeNotLegacy:
  ${EndIf}

  StrLen $R1 $R0
  StrLen $R2 "${APP_FILENAME}"
  ${If} $R1 >= $R2
    IntOp $R3 $R1 - $R2
    StrCpy $R4 $R0 $R2 $R3
    StrCmp $R4 "${APP_FILENAME}" 0 oseNormalizeAppend
    IntOp $R3 $R3 - 1
    ${If} $R3 >= 0
      StrCpy $R5 $R0 1 $R3
      ${If} $R5 == "\"
      ${OrIf} $R5 == "/"
        Return
      ${EndIf}
    ${EndIf}
  ${EndIf}

  oseNormalizeAppend:
    StrCpy $R0 "$R0\${APP_FILENAME}"
FunctionEnd

; Opening the installer again brings the open window forward.
!macro preInit
  ${IfNot} ${Silent}
  ${AndIfNot} ${UAC_IsInnerInstance}
    FindWindow $0 "" "${OSE_WINDOW_CHINESE}"
    ${If} $0 = 0
      FindWindow $0 "" "${OSE_WINDOW_ENGLISH}"
    ${EndIf}
    ${If} $0 <> 0
      SendMessage $0 0x112 0xF120 0 /TIMEOUT=2000 ; restores a minimized window
      System::Call 'user32::SetForegroundWindow(p r0)'
      !insertmacro quitSuccess
    ${EndIf}
  ${EndIf}
!macroend

; An installation for all users needs the administrator prompt of the plain pages.
!macro customInit
  Call OSEFindLegacyInstall
  ${IfNot} ${Silent}
  ${AndIfNot} ${UAC_IsInnerInstance}
  ${AndIf} $hasPerMachineInstallation != "1"
    Call OSEShowWindow
  ${EndIf}
!macroend

; These functions use names that electron-builder defines after this file.
!macro customHeader
  ; Recognizes an installed 0.2.3/0.3.0 OpenScience Enhanced instance through
  ; its registry owner and both old executables. Only that exact folder is kept
  ; as an in-place upgrade target; other paths still receive the new leaf.
  Function OSEFindLegacyInstall
    StrCpy $oseLegacyFolder ""
    ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $R1 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${If} $R0 == ""
    ${OrIf} $R1 == ""
    ${OrIf} $R0 != $INSTDIR
      Return
    ${EndIf}

    oseLegacyTrim:
      StrCpy $R2 $R0 1 -1
      ${If} $R2 == "\"
      ${OrIf} $R2 == "/"
        StrCpy $R0 $R0 -1
        Goto oseLegacyTrim
      ${EndIf}

    StrLen $R2 "${OSE_LEGACY_FOLDER}"
    StrLen $R3 $R0
    ${If} $R3 <= $R2
      Return
    ${EndIf}
    IntOp $R4 $R3 - $R2
    StrCpy $R5 $R0 $R2 $R4
    StrCmp $R5 "${OSE_LEGACY_FOLDER}" 0 oseLegacyExit
    IntOp $R4 $R4 - 1
    StrCpy $R5 $R0 1 $R4
    StrCmp $R5 "\" 0 oseLegacyExit
    ; A second update can find the new executable in the original install folder.
    ${If} ${FileExists} "$R0\${APP_EXECUTABLE_FILENAME}"
    ${AndIf} ${FileExists} "$R0\${UNINSTALL_FILENAME}"
      StrCpy $oseLegacyFolder "$R0"
    ${ElseIf} ${FileExists} "$R0\${OSE_LEGACY_APP}"
    ${AndIf} ${FileExists} "$R0\${OSE_LEGACY_UNINSTALLER}"
      StrCpy $oseLegacyFolder "$R0"
    ${EndIf}
    oseLegacyExit:
  FunctionEnd

  ; Shows the setup window and waits for the choice made there. Returns without one
  ; when the window can't be shown.
  Function OSEShowWindow
    InitPluginsDir
    File "/oname=$PLUGINSDIR\SciNexusSetup.exe" "${OSE_SETUP_EXE}"
    ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    System::Call 'kernel32::GetCurrentProcessId()i.R1'
    FileOpen $0 "$PLUGINSDIR\setup.ini" w
    FileWriteUTF16LE /BOM $0 "[setup]$\r$\n"
    FileWriteUTF16LE $0 "version=${VERSION}$\r$\n"
    FileWriteUTF16LE $0 "previous=$R0$\r$\n"
    FileWriteUTF16LE $0 "folder=$INSTDIR$\r$\n"
    FileWriteUTF16LE $0 "leaf=${APP_FILENAME}$\r$\n"
    FileWriteUTF16LE $0 "size=${ESTIMATED_SIZE}$\r$\n"
    FileWriteUTF16LE $0 "installer=$EXEPATH$\r$\n"
    FileWriteUTF16LE $0 "app=${APP_EXECUTABLE_FILENAME}$\r$\n"
    FileWriteUTF16LE $0 "process=$R1$\r$\n"
    FileWriteUTF16LE $0 "legacy=$oseLegacyFolder$\r$\n"
    FileWriteUTF16LE $0 "legacyapp=${OSE_LEGACY_APP}$\r$\n"
    FileClose $0

    StrCpy $R2 "$PLUGINSDIR\SciNexusSetup.exe"
    StrCpy $R3 "$PLUGINSDIR"
    System::Call '*(i 68, i, i, i, i, i, i, i, i, i, i, i, i, i, i, i, i)p.r1' ; STARTUPINFO
    System::Call '*(p, p, i, i)p.r2' ; PROCESS_INFORMATION
    System::Call 'kernel32::CreateProcessW(w R2, p 0, p 0, p 0, i 0, i 0, p 0, w R3, p r1, p r2)i.r0'
    System::Call '*$2(p.r3, p.r4, i.r5)'
    System::Free $1
    System::Free $2
    ${If} $0 = 0
      Return
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r4)'
    System::Call 'user32::AllowSetForegroundWindow(i r5)'

    StrCpy $6 0
    ${Do}
      ; Read in this order: the choice is written before the window can end.
      System::Call 'kernel32::WaitForSingleObject(p r3, i 100)i.r7'
      ${If} ${FileExists} "$PLUGINSDIR\choice.ini"
        ${Break}
      ${EndIf}
      ${If} $7 = 0
        System::Call 'kernel32::GetExitCodeProcess(p r3, *i.r8)'
        System::Call 'kernel32::CloseHandle(p r3)'
        ${If} $8 = 0
          SetErrorLevel 1
          Quit
        ${EndIf}
        Return
      ${EndIf}
      ${IfNot} ${FileExists} "$PLUGINSDIR\window.ready"
        IntOp $6 $6 + 1
        ${If} $6 > 300 ; 30 seconds
          System::Call 'kernel32::TerminateProcess(p r3, i 1)'
          System::Call 'kernel32::WaitForSingleObject(p r3, i 5000)'
          System::Call 'kernel32::CloseHandle(p r3)'
          Return
        ${EndIf}
      ${EndIf}
    ${Loop}

    ReadINIStr $R0 "$PLUGINSDIR\choice.ini" "choice" "folder"
    ReadINIStr $0 "$PLUGINSDIR\choice.ini" "choice" "language"
    ${If} $R0 == ""
      SetErrorLevel 4
      Quit
    ${EndIf}
    Call OSENormalizeDirectory
    StrCpy $INSTDIR $R0
    StrCpy $LANGUAGE $0
    StrCpy $oseWindow $3
    SetSilent silent
  FunctionEnd

  ; Opens the app once, then lets the setup window finish.
  Function .onInstSuccess
    ${If} $oseWindow == ""
      Return
    ${EndIf}
    StrCpy $0 "ok"
    ${IfNot} ${isForceRun} ; the install section has opened it already
      StrCpy $1 ""
      ${If} ${isUpdated}
        StrCpy $1 "--updated"
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    ${EndIf}
    StrCpy $1 0
    ${If} $0 == "ok"
    ${OrIf} $0 == "fallback"
      StrCpy $1 1
    ${EndIf}
    ClearErrors
    FileOpen $0 "$PLUGINSDIR\result.part" w
    IfErrors oseResultFailed
    FileWriteUTF16LE /BOM $0 "[result]$\r$\nlaunched=$1$\r$\n"
    FileClose $0
    IfErrors oseResultFailed
    Rename "$PLUGINSDIR\result.part" "$PLUGINSDIR\result.ini"
    IfErrors oseResultFailed

    ; The temporary folder can only be removed once the window has closed.
    SetOutPath "$TEMP"
    RMDir /r "$PLUGINSDIR\7z-out"
    Delete "$PLUGINSDIR\app-64.7z"
    System::Call 'kernel32::WaitForSingleObject(p $oseWindow, i -1)'
    Return
    oseResultFailed:
      SetErrorLevel 3
      Quit
  FunctionEnd
!macroend

; Same as electron-builder's own check, but its message stays away from the setup
; window, which explains the failure itself.
!macro customUnInstallCheck
  ${If} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${ElseIf} $R0 <> 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

; electron-builder carries on when files could not be written, for example on a full
; disk. Compare with the packaged size so that a broken copy is never called finished.
!macro customInstall
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  ${IfNot} ${FileExists} "$appExe"
  ${OrIf} $0 < ${ESTIMATED_SIZE}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(OSE_INCOMPLETE)" /SD IDOK
    SetErrorLevel 4
    Quit
  ${EndIf}

  ; Magpie discovers the product through this empty per-user directory. Never
  ; create or write it for another account, and never place credentials here.
  ${If} $installMode == "CurrentUser"
    ClearErrors
    SetShellVarContext current
    CreateDirectory "$PROFILE\.config"
    CreateDirectory "$PROFILE\.config\openscience-enhanced"
    ${If} ${Errors}
      DetailPrint "The Magpie discovery directory could not be created."
    ${EndIf}
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------
; Plain pages, only used when the setup window can't be shown.
; ---------------------------------------------------------------------------

!define OSE_BG "121316"
!define OSE_FIELD "1B1D21"
!define OSE_TEXT "F5F6F7"
!define OSE_MUTED "A3A8B0"
!define OSE_ACCENT "93C5FD"

; MUI uses these for the header and colors of the progress page.
!define MUI_BGCOLOR "${OSE_BG}"
!define MUI_TEXTCOLOR "${OSE_TEXT}"

Var oseDialog
Var oseControl
Var oseDirEdit
Var oseLicenseEdit
Var oseFontTitle
Var oseFontBody
Var oseFontSmall
Var oseLaunchAttempted
Var oseChosenDir
Var oseInstallTriggered

LangString OSE_WINDOW_TITLE 2052 "${OSE_WINDOW_CHINESE}"
LangString OSE_WINDOW_TITLE 1033 "${OSE_WINDOW_ENGLISH}"
LangString OSE_TITLE 2052 "安装科研枢纽"
LangString OSE_TITLE 1033 "Install SciNexus"
LangString OSE_SUBTITLE 2052 "科研枢纽  ·  版本 ${VERSION}"
LangString OSE_SUBTITLE 1033 "SciNexus  ·  Version ${VERSION}"
LangString OSE_DIR_LABEL 2052 "安装位置"
LangString OSE_DIR_LABEL 1033 "Install location"
LangString OSE_BROWSE 2052 "更改"
LangString OSE_BROWSE 1033 "Change"
LangString OSE_LICENSE_LABEL 2052 "许可与声明"
LangString OSE_LICENSE_LABEL 1033 "License and notices"
LangString OSE_FOOTER 2052 "点击安装即表示你同意许可与声明。"
LangString OSE_FOOTER 1033 "By installing, you accept the license and notices."
LangString OSE_CTA 2052 "立即安装"
LangString OSE_CTA 1033 "Install"
LangString OSE_DONE 2052 "完成"
LangString OSE_DONE 1033 "Done"
LangString OSE_PICK_DIR 2052 "选择科研枢纽的安装位置"
LangString OSE_PICK_DIR 1033 "Choose where to install SciNexus"
LangString OSE_BAD_DIR 2052 "请填写完整路径，例如 D:\Apps。"
LangString OSE_BAD_DIR 1033 "Enter a full path, for example D:\Apps."
LangString OSE_PROGRESS_TITLE 2052 "正在安装科研枢纽"
LangString OSE_PROGRESS_TITLE 1033 "Installing SciNexus"
LangString OSE_PROGRESS_SUBTITLE 2052 "完成后会自动打开应用。"
LangString OSE_PROGRESS_SUBTITLE 1033 "The app opens when setup finishes."
LangString OSE_FINISH_TITLE 2052 "安装完成"
LangString OSE_FINISH_TITLE 1033 "Installation complete"
LangString OSE_FINISH_SUBTITLE 2052 "正在打开科研枢纽"
LangString OSE_FINISH_SUBTITLE 1033 "Opening SciNexus"
LangString OSE_FINISH_BODY 2052 "桌面和开始菜单里都有快捷方式。现在可以关闭这个窗口。"
LangString OSE_FINISH_BODY 1033 "Shortcuts are on your desktop and in the Start menu. You can close this window now."
LangString OSE_INCOMPLETE 2052 "安装没有完成：有些文件没有写入，可能是磁盘空间不足，或被安全软件拦截。处理后可以重新安装。你的项目、对话和设置没有改动。"
LangString OSE_INCOMPLETE 1033 "Setup didn't finish: some files could not be written. The disk may be full, or security software may have blocked them. Fix that, then install again. Your projects, chats and settings were not changed."

!ifndef OSE_LICENSE_UTF16
  !define OSE_LICENSE_UTF16 "${BUILD_RESOURCES_DIR}\installer-license-utf16le.txt"
!endif

; Electron-builder's assisted installer still requests the install-mode page.
; Keep the default current-user mode and skip that page without changing the
; uninstaller or the per-machine upgrade path.
!macro customInstallMode
  ${If} $hasPerMachineInstallation == "1"
  ${AndIf} $hasPerUserInstallation == "0"
    StrCpy $isForceMachineInstall "1"
  ${Else}
    StrCpy $isForceCurrentInstall "1"
  ${EndIf}
!macroend

!macro OSE_LABEL AREA TEXT COLOR FONT
  ${NSD_CreateLabel} ${AREA} "${TEXT}"
  Pop $oseControl
  SetCtlColors $oseControl "${COLOR}" "${OSE_BG}"
  SendMessage $oseControl ${WM_SETFONT} ${FONT} 1
!macroend

!macro OSE_PAGE_BEGIN
  nsDialogs::Create 1044
  Pop $oseDialog
  ${If} $oseDialog == "error"
    Abort
  ${EndIf}
  Call muiPageLoadFullWindow
  SetCtlColors $HWNDPARENT "" "${OSE_BG}"
  SetCtlColors $oseDialog "" "${OSE_BG}"
  SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:$(OSE_WINDOW_TITLE)"
  CreateFont $oseFontTitle "Microsoft YaHei UI" "15" "700"
  CreateFont $oseFontBody "Microsoft YaHei UI" "10" "400"
  CreateFont $oseFontSmall "Microsoft YaHei UI" "9" "400"
  File "/oname=$PLUGINSDIR\ose-brand.ico" "${BUILD_RESOURCES_DIR}\icon.ico"
  ${NSD_CreateIcon} 12u 9u 38u 38u ""
  Pop $oseControl
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\ose-brand.ico", i 1, i 64, i 64, i 0x10)p.r0'
  SendMessage $oseControl ${STM_SETICON} $0 0
!macroend

Function OSEInstallClick
  Pop $0
  ${If} $oseInstallTriggered == "1"
    Return
  ${EndIf}
  StrCpy $oseInstallTriggered "1"
  GetDlgItem $1 $HWNDPARENT 1
  EnableWindow $1 1
  SendMessage $1 ${BM_CLICK} 0 0
FunctionEnd

Function OSEWelcomeBrowse
  Pop $0
  ${NSD_GetText} $oseDirEdit $R0
  nsDialogs::SelectFolderDialog "$(OSE_PICK_DIR)" "$R0"
  Pop $R0
  ${If} $R0 == ""
  ${OrIf} $R0 == "error"
    Return
  ${EndIf}
  Call OSENormalizeDirectory
  StrCpy $INSTDIR $R0
  ${NSD_SetText} $oseDirEdit "$INSTDIR"
FunctionEnd

!macro customWelcomePage
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGE_FUNCTION_FULLWINDOW
  Page custom OSEWelcomeCreate OSEWelcomeLeave

  Function OSEWelcomeCreate
    StrCpy $oseInstallTriggered "0"
    !insertmacro OSE_PAGE_BEGIN

    !insertmacro OSE_LABEL "56u 8u 256u 21u" "$(OSE_TITLE)" "${OSE_TEXT}" $oseFontTitle
    !insertmacro OSE_LABEL "56u 31u 256u 13u" "$(OSE_SUBTITLE)" "${OSE_MUTED}" $oseFontBody
    !insertmacro OSE_LABEL "12u 56u 160u 13u" "$(OSE_DIR_LABEL)" "${OSE_TEXT}" $oseFontBody

    ${NSD_CreateText} 12u 71u 238u 16u "$INSTDIR"
    Pop $oseDirEdit
    SetCtlColors $oseDirEdit "${OSE_TEXT}" "${OSE_FIELD}"
    SendMessage $oseDirEdit ${WM_SETFONT} $oseFontBody 1

    ${NSD_CreateBrowseButton} 256u 71u 56u 16u "$(OSE_BROWSE)"
    Pop $oseControl
    SendMessage $oseControl ${WM_SETFONT} $oseFontBody 1
    ${NSD_OnClick} $oseControl OSEWelcomeBrowse

    !insertmacro OSE_LABEL "12u 94u 260u 13u" "$(OSE_LICENSE_LABEL)" "${OSE_TEXT}" $oseFontBody

    nsDialogs::CreateControl EDIT ${DEFAULT_STYLES}|${WS_TABSTOP}|${ES_AUTOVSCROLL}|${ES_MULTILINE}|${WS_VSCROLL} ${WS_EX_CLIENTEDGE} 12u 109u 300u 46u ""
    Pop $oseLicenseEdit
    SetCtlColors $oseLicenseEdit "${OSE_TEXT}" "${OSE_FIELD}"
    SendMessage $oseLicenseEdit ${WM_SETFONT} $oseFontSmall 1
    SendMessage $oseLicenseEdit ${EM_SETLIMITTEXT} 0 0

    File "/oname=$PLUGINSDIR\ose-license.txt" "${OSE_LICENSE_UTF16}"
    FileOpen $0 "$PLUGINSDIR\ose-license.txt" r
    ${If} $0 != ""
      oseLicenseLoop:
        ClearErrors
        FileReadUTF16LE $0 $R2 4096
        IfErrors oseLicenseDone
        oseTrimLicenseLine:
          StrCpy $R3 $R2 "" -1
          ${If} $R3 == "$\r"
          ${OrIf} $R3 == "$\n"
            StrCpy $R2 $R2 -1
            Goto oseTrimLicenseLine
          ${EndIf}
        SendMessage $oseLicenseEdit ${EM_SETSEL} -1 -1
        SendMessage $oseLicenseEdit ${EM_REPLACESEL} 0 "STR:$R2$\r$\n"
        Goto oseLicenseLoop
      oseLicenseDone:
      FileClose $0
    ${EndIf}
    SendMessage $oseLicenseEdit ${EM_SETSEL} 0 0
    SendMessage $oseLicenseEdit ${EM_SETREADONLY} 1 0

    !insertmacro OSE_LABEL "12u 166u 204u 13u" "$(OSE_FOOTER)" "${OSE_MUTED}" $oseFontSmall

    ${NSD_CreateButton} 226u 161u 86u 20u "$(OSE_CTA)"
    Pop $oseControl
    SendMessage $oseControl ${WM_SETFONT} $oseFontBody 1
    ${NSD_OnClick} $oseControl OSEInstallClick

    ShowWindow $mui.Button.Next ${SW_HIDE}
    nsDialogs::Show
    ShowWindow $mui.Button.Next ${SW_SHOW}
    Call muiPageUnloadFullWindow
  FunctionEnd

  Function OSEWelcomeLeave
    ${NSD_GetText} $oseDirEdit $R0
    ${If} $R0 == ""
      StrCpy $oseInstallTriggered "0"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(OSE_BAD_DIR)"
      Abort
    ${EndIf}
    StrCpy $R1 $R0 1
    StrCpy $R2 $R0 1 1
    StrCpy $R3 $R0 2
    ${If} $R2 == ":"
      StrCpy $R4 $R0 1 2
      ${If} $R4 != "\"
      ${AndIf} $R4 != "/"
        StrCpy $oseInstallTriggered "0"
        MessageBox MB_OK|MB_ICONEXCLAMATION "$(OSE_BAD_DIR)"
        Abort
      ${EndIf}
    ${ElseIf} $R3 != "\\"
      StrCpy $oseInstallTriggered "0"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(OSE_BAD_DIR)"
      Abort
    ${EndIf}
    ClearErrors
    GetFullPathName $R0 "$R0"
    ${If} ${Errors}
    ${OrIf} $R0 == ""
      StrCpy $oseInstallTriggered "0"
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(OSE_BAD_DIR)"
      Abort
    ${EndIf}
    Call OSENormalizeDirectory
    StrCpy $INSTDIR $R0
    ; multiUserUi resets $INSTDIR through setInstallModePerUser before the
    ; progress page; keep the path confirmed here for OSEInstFilesPre.
    StrCpy $oseChosenDir $R0
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_PRE OSEInstFilesPre
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW OSEInstFilesShow
  !define MUI_INSTFILESPAGE_COLORS "${OSE_TEXT} ${OSE_BG}"

  Function OSEInstFilesPre
    ${If} $oseChosenDir != ""
      StrCpy $INSTDIR $oseChosenDir
    ${EndIf}
  FunctionEnd

  Function OSEInstFilesShow
    SendMessage $mui.Header.Text ${WM_SETTEXT} 0 "STR:$(OSE_PROGRESS_TITLE)"
    SendMessage $mui.Header.SubText ${WM_SETTEXT} 0 "STR:$(OSE_PROGRESS_SUBTITLE)"
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $0 1006
    GetDlgItem $2 $0 1004
    GetDlgItem $3 $0 1027
    GetDlgItem $4 $0 1016
    ShowWindow $3 ${SW_HIDE}
    ShowWindow $4 ${SW_HIDE}
    SetCtlColors $HWNDPARENT "" "${OSE_BG}"
    SetCtlColors $0 "" "${OSE_BG}"
    SetCtlColors $1 "${OSE_TEXT}" "${OSE_BG}"
    SendMessage $2 ${PBM_SETBKCOLOR} 0 0x211D1B
    SendMessage $2 ${PBM_SETBARCOLOR} 0 0xF6823B
    SendMessage $1 ${WM_SETFONT} $oseFontBody 1
    SendMessage $mui.Header.Text ${WM_SETFONT} $oseFontBody 1
    SendMessage $mui.Header.SubText ${WM_SETFONT} $oseFontSmall 1
  FunctionEnd
!macroend

!macro customFinishPage
  !insertmacro MUI_PAGE_INIT
  Page custom OSEFinishCreate OSEFinishLeave

  Function OSEFinishCreate
    !insertmacro OSE_PAGE_BEGIN
    !insertmacro OSE_LABEL "56u 8u 256u 21u" "$(OSE_FINISH_TITLE)" "${OSE_TEXT}" $oseFontTitle
    !insertmacro OSE_LABEL "56u 31u 256u 13u" "$(OSE_FINISH_SUBTITLE)" "${OSE_ACCENT}" $oseFontBody
    !insertmacro OSE_LABEL "12u 66u 300u 30u" "$(OSE_FINISH_BODY)" "${OSE_TEXT}" $oseFontBody

    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(OSE_DONE)"

    ; Interactive installs launch once on success. Silent installs never create
    ; this page, and the template's default remains no-launch unless /force-run.
    StrCmp $oseLaunchAttempted "1" oseLaunchAlreadyDone
    StrCpy $oseLaunchAttempted "1"
    ${If} $launchLink != ""
      ${If} ${isUpdated}
        StrCpy $R1 "--updated"
      ${Else}
        StrCpy $R1 ""
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $R0 "$launchLink" "open" "$R1"
    ${EndIf}
    oseLaunchAlreadyDone:

    nsDialogs::Show
    Call muiPageUnloadFullWindow
  FunctionEnd

  Function OSEFinishLeave
  FunctionEnd
!macroend

!endif
