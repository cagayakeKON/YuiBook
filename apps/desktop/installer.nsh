; 文件类型登记。electron-builder 自带的写法只在整机安装时管用，所以按用户登记写在这里。
; 只加进“打开方式”，不碰默认程序：不写扩展名本身的默认值，也不碰 UserChoice。
; 卸载只删自己写的那几项，别的程序和用户自己的留着。

!ifndef YUI_ROOT
  ; 测试时换成一把临时的键，走的还是下面同一套
  !define YUI_ROOT "Software"
!endif
!define YUI_CLASSES "${YUI_ROOT}\Classes"

!macro yuiRefresh
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro yuiKind KIND NAME
  WriteRegStr HKCU "${YUI_CLASSES}\${APP_ID}.${KIND}" "" "${NAME}"
  WriteRegStr HKCU "${YUI_CLASSES}\${APP_ID}.${KIND}" "AppUserModelID" "${APP_ID}"
  WriteRegStr HKCU "${YUI_CLASSES}\${APP_ID}.${KIND}\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "${YUI_CLASSES}\${APP_ID}.${KIND}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend
!macro yuiAddType EXT KIND
  WriteRegStr HKCU "${YUI_CLASSES}\${EXT}\OpenWithProgids" "${APP_ID}.${KIND}" ""
  WriteRegStr HKCU "${YUI_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" "${EXT}" ""
  WriteRegStr HKCU "${YUI_ROOT}\${APP_ID}\Capabilities\FileAssociations" "${EXT}" "${APP_ID}.${KIND}"
!macroend
; NSIS 的 /ifempty 只看有没有子键，不看有没有值。直接用会把别的程序登记在里面的值一起删掉，所以先确认一个值也没有
!macro yuiDropEmpty KEY
  Push $0
  ClearErrors
  EnumRegValue $0 HKCU "${KEY}" 0
  ${If} ${Errors}
    DeleteRegKey /ifempty HKCU "${KEY}"
  ${EndIf}
  ClearErrors
  Pop $0
!macroend
!macro yuiDropType EXT KIND
  DeleteRegValue HKCU "${YUI_CLASSES}\${EXT}\OpenWithProgids" "${APP_ID}.${KIND}"
  !insertmacro yuiDropEmpty "${YUI_CLASSES}\${EXT}\OpenWithProgids"
  !insertmacro yuiDropEmpty "${YUI_CLASSES}\${EXT}"
!macroend

!macro yuiRegister
  ${If} $LANGUAGE == 2052
    !insertmacro yuiKind "book" "${PRODUCT_NAME} 书籍"
    !insertmacro yuiKind "sound" "${PRODUCT_NAME} 录音或歌词"
    WriteRegStr HKCU "${YUI_ROOT}\${APP_ID}\Capabilities" "ApplicationDescription" "读完一本外语小说"
  ${Else}
    !insertmacro yuiKind "book" "${PRODUCT_NAME} book"
    !insertmacro yuiKind "sound" "${PRODUCT_NAME} recording or lyrics"
    WriteRegStr HKCU "${YUI_ROOT}\${APP_ID}\Capabilities" "ApplicationDescription" "Read a whole novel in another language"
  ${EndIf}
  WriteRegStr HKCU "${YUI_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${YUI_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr HKCU "${YUI_ROOT}\${APP_ID}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${YUI_ROOT}\${APP_ID}\Capabilities" "ApplicationIcon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  !insertmacro yuiAddType ".epub" "book"
  !insertmacro yuiAddType ".pdf" "book"
  !insertmacro yuiAddType ".txt" "book"
  !insertmacro yuiAddType ".mp3" "sound"
  !insertmacro yuiAddType ".m4a" "sound"
  !insertmacro yuiAddType ".m4b" "sound"
  !insertmacro yuiAddType ".lrc" "sound"
  WriteRegStr HKCU "${YUI_ROOT}\RegisteredApplications" "${PRODUCT_NAME}" "${YUI_ROOT}\${APP_ID}\Capabilities"
  !insertmacro yuiRefresh
!macroend

!macro yuiUnregister
  DeleteRegValue HKCU "${YUI_ROOT}\RegisteredApplications" "${PRODUCT_NAME}"
  !insertmacro yuiDropType ".epub" "book"
  !insertmacro yuiDropType ".pdf" "book"
  !insertmacro yuiDropType ".txt" "book"
  !insertmacro yuiDropType ".mp3" "sound"
  !insertmacro yuiDropType ".m4a" "sound"
  !insertmacro yuiDropType ".m4b" "sound"
  !insertmacro yuiDropType ".lrc" "sound"
  DeleteRegKey HKCU "${YUI_CLASSES}\${APP_ID}.book"
  DeleteRegKey HKCU "${YUI_CLASSES}\${APP_ID}.sound"
  DeleteRegKey HKCU "${YUI_CLASSES}\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegKey HKCU "${YUI_ROOT}\${APP_ID}"
  !insertmacro yuiRefresh
!macroend

!macro customInstall
  !insertmacro yuiRegister
  ; 更新后直接重新打开。自带的写法要经过资源管理器，会换成另一套环境，资源管理器没在运行时也打不开。
  ; 用管理员身份运行安装程序时还是交给它，免得应用也带着管理员权限
  ${if} ${isForceRun}
    StrCpy $R9 "0"
    !if "${APP_ID}" == "app.yuibook.desktop.test"
      ; GitHub 的一次性测试机没有交互式资源管理器，必须继承演练专用的用户目录。
      ReadEnvStr $R9 "YUIBOOK_THROWAWAY_WINDOWS"
    !endif
    ${ifNot} ${UAC_IsAdmin}
    ${orIf} $R9 == "1"
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --updated'
      !insertmacro quitSuccess
    ${endIf}
  ${endIf}
!macroend
; 升级时旧的卸载程序也会跑一次，那时留着，新版会照着重写
!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro yuiUnregister
  ${endIf}
!macroend
