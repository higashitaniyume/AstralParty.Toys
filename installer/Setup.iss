; 兜底值只用于手动编译：CI 由 Build-Installer.ps1 从 csproj 的 <Version> 传 -DProductVersion，
; 所以正式安装器始终跟程序版本一致。手动编译前请先同步这里。
#ifndef ProductVersion
  #define ProductVersion "2.0.1"
#endif

[Setup]
AppId={{8E9C6C61-5A60-4EF0-AD84-8F59E877A663}
AppName=AstralParty.Toys
AppVersion={#ProductVersion}
AppPublisher=higashitaniyume
AppPublisherURL=https://github.com/higashitaniyume/AstralParty.Toys
DefaultDirName={localappdata}\Programs\AstralParty.Toys
DefaultGroupName=AstralParty.Toys
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDirectory}
OutputBaseFilename={#OutputBaseName}
SetupIconFile={#RepoRoot}\src\AstralParty.Toys\WebUI\images\UT_AccountHeadShot_70902.ico
UninstallDisplayIcon={app}\AstralParty.Toys.exe
LicenseFile={#RepoRoot}\LICENSE
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
DisableDirPage=no
UsePreviousAppDir=yes
UsePreviousTasks=yes
LanguageDetectionMethod=none
ShowLanguageDialog=no
CloseApplications=yes
RestartApplications=no
Uninstallable=yes
VersionInfoVersion={#ProductVersion}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "startmenuicon"; Description: "Create a Start menu shortcut"; GroupDescription: "Shortcuts:"
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked
Name: "protocolregistration"; Description: "Register aspatoys:// protocol (let webpages open Toys)"; GroupDescription: "Additional:"

[Files]
Source: "{#PublishDirectory}\*"; DestDir: "{app}"; Excludes: "LICENSE.txt"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#RepoRoot}\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\AstralParty.Toys\AstralParty.Toys"; Filename: "{app}\AstralParty.Toys.exe"; WorkingDir: "{app}"; Tasks: startmenuicon
Name: "{userdesktop}\AstralParty.Toys"; Filename: "{app}\AstralParty.Toys.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
; aspatoys:// 协议：网页点安装链接时唤起工具箱（当前用户，不需要管理员）。只在安装时勾选了
; protocolregistration 任务才注册；卸载时随安装器一起删除。单文件版和便携版不走安装器，不注册。
Root: HKCU; Subkey: "Software\Classes\aspatoys"; ValueType: string; ValueName: ""; ValueData: "URL:AstralParty.Toys Protocol"; Flags: uninsdeletekey; Check: RegisterProtocol
Root: HKCU; Subkey: "Software\Classes\aspatoys"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""; Flags: uninsdeletekey; Check: RegisterProtocol
Root: HKCU; Subkey: "Software\Classes\aspatoys\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\AstralParty.Toys.exe"" ""%1"""; Flags: uninsdeletekey; Check: RegisterProtocol

[InstallDelete]
Type: files; Name: "{userprograms}\AstralParty.Toys\AstralParty.Toys.lnk"; Check: RemoveStartMenuShortcut
Type: files; Name: "{userdesktop}\AstralParty.Toys.lnk"; Check: RemoveDesktopShortcut

[UninstallDelete]
; 安装版支持目录增量原地更新：后续版本新增的托管程序集与资源子目录不一定登记在首次安装的 unins000.dat 中，
; 卸载时在此一并清理应用专属文件，避免残留。
Type: files; Name: "{app}\*.dll"
Type: files; Name: "{app}\*.json"
Type: filesandordirs; Name: "{app}\Protocol"
Type: filesandordirs; Name: "{app}\GameData"
Type: filesandordirs; Name: "{app}\Assets"
Type: filesandordirs; Name: "{app}\runtimes"

[Code]
function VersionPart(var Value: String): Integer;
var
  Position: Integer;
  Part: String;
begin
  Position := Pos('.', Value);
  if Position = 0 then begin Part := Value; Value := ''; end
  else begin Part := Copy(Value, 1, Position - 1); Delete(Value, 1, Position); end;
  Result := StrToIntDef(Part, 0);
end;

function IsNewer(const InstalledVersion: String): Boolean;
var
  Existing, Incoming: String;
  I, A, B: Integer;
begin
  Existing := InstalledVersion;
  Incoming := '{#ProductVersion}';
  Result := False;
  for I := 1 to 4 do begin
    A := VersionPart(Existing); B := VersionPart(Incoming);
    if A > B then begin Result := True; Exit; end;
    if A < B then Exit;
  end;
end;

function InitializeSetup(): Boolean;
var
  ExistingVersion: String;
begin
  Result := True;
  if RegQueryStringValue(HKCU64, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{8E9C6C61-5A60-4EF0-AD84-8F59E877A663}_is1', 'DisplayVersion', ExistingVersion) then
    if IsNewer(ExistingVersion) then begin
      SuppressibleMsgBox('A newer version of AstralParty.Toys is already installed. Setup cannot downgrade it.', mbError, MB_OK, IDOK);
      Result := False;
    end;
end;

function RemoveStartMenuShortcut(): Boolean;
begin
  Result := not WizardIsTaskSelected('startmenuicon');
end;

function RemoveDesktopShortcut(): Boolean;
begin
  Result := not WizardIsTaskSelected('desktopicon');
end;

function RegisterProtocol(): Boolean;
begin
  Result := WizardIsTaskSelected('protocolregistration');
end;

var
  ShouldClearTargetDir: Boolean;

function NormalizeDir(const Directory: String): String;
var
  S: String;
begin
  S := Trim(Directory);
  StringChangeEx(S, '/', '\', True);
  while (Length(S) > 3) and (S[Length(S)] = '\') do
    Delete(S, Length(S), 1);
  if (Length(S) = 2) and (S[2] = ':') then
    S := S + '\';
  Result := Lowercase(S);
end;

function IsProtectedPathMatch(const Normalized, Candidate: String): Boolean;
var
  Target: String;
begin
  Target := NormalizeDir(Candidate);
  Result := (Target <> '') and (Normalized = Target);
end;

function IsProtectedDirectory(const Directory: String): Boolean;
var
  N, UserProfile: String;
begin
  N := NormalizeDir(Directory);
  Result := True;
  if (N = '') or ((Length(N) <= 3) and (Length(N) >= 2) and (N[2] = ':')) then Exit;
  UserProfile := GetEnv('USERPROFILE');
  if IsProtectedPathMatch(N, ExpandConstant('{win}')) or
     IsProtectedPathMatch(N, ExpandConstant('{sys}')) or
     IsProtectedPathMatch(N, ExpandConstant('{autopf}')) or
     IsProtectedPathMatch(N, ExpandConstant('{autopf32}')) or
     IsProtectedPathMatch(N, ExpandConstant('{autopf64}')) or
     IsProtectedPathMatch(N, ExpandConstant('{commonpf}')) or
     IsProtectedPathMatch(N, ExpandConstant('{commonpf32}')) or
     IsProtectedPathMatch(N, ExpandConstant('{commonpf64}')) or
     IsProtectedPathMatch(N, ExpandConstant('{commoncf}')) or
     IsProtectedPathMatch(N, ExpandConstant('{localappdata}')) or
     IsProtectedPathMatch(N, AddBackslash(ExpandConstant('{localappdata}')) + 'Programs') or
     IsProtectedPathMatch(N, ExpandConstant('{userappdata}')) or
     IsProtectedPathMatch(N, ExpandConstant('{userdocs}')) or
     IsProtectedPathMatch(N, ExpandConstant('{userdesktop}')) or
     IsProtectedPathMatch(N, ExpandConstant('{userstartup}')) or
     IsProtectedPathMatch(N, ExpandConstant('{tmp}')) or
     ((UserProfile <> '') and (
       IsProtectedPathMatch(N, UserProfile) or
       IsProtectedPathMatch(N, AddBackslash(UserProfile) + 'Downloads'))) then
    Exit;
  Result := False;
end;

function IsDirectoryEmpty(const Directory: String): Boolean;
var
  FindRec: TFindRec;
begin
  Result := True;
  if FindFirst(AddBackslash(Directory) + '*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
        begin
          Result := False;
          Exit;
        end;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

function IsExistingToysInstall(const Directory: String): Boolean;
var
  BaseDir, RegInstallLoc: String;
begin
  Result := False;
  BaseDir := AddBackslash(Directory);
  if not FileExists(BaseDir + 'unins000.exe') then Exit;
  if FileExists(BaseDir + 'AstralParty.Toys.exe') or FileExists(BaseDir + 'AstralParty.Toys.dll') then
  begin
    Result := True;
    Exit;
  end;
  if RegQueryStringValue(HKCU64, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{8E9C6C61-5A60-4EF0-AD84-8F59E877A663}_is1', 'InstallLocation', RegInstallLoc) then
    if NormalizeDir(RegInstallLoc) = NormalizeDir(Directory) then
      Result := True;
end;

function IsExistingToysPortable(const Directory: String): Boolean;
var
  BaseDir: String;
begin
  BaseDir := AddBackslash(Directory);
  Result := FileExists(BaseDir + 'AstralParty.Toys.exe') and FileExists(BaseDir + 'AstralParty.Toys.dll');
end;

function IsClearableToysDirectory(const Directory: String): Boolean;
begin
  Result := (not IsProtectedDirectory(Directory)) and
            (IsExistingToysInstall(Directory) or IsExistingToysPortable(Directory));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Directory, Probe: String;
  WasPresent: Boolean;
begin
  Result := True;
  if CurPageID <> wpSelectDir then Exit;
  if WizardSilent then Exit;
  ShouldClearTargetDir := False;
  Directory := WizardDirValue;
  if IsProtectedDirectory(Directory) then
  begin
    MsgBox('AstralParty.Toys cannot be installed directly into a system or user root folder. Choose a dedicated empty subfolder instead.', mbError, MB_OK);
    Result := False; Exit;
  end;
  WasPresent := DirExists(Directory);
  if WasPresent and not IsDirectoryEmpty(Directory) then
  begin
    if not IsClearableToysDirectory(Directory) then
    begin
      MsgBox('The selected folder is not empty. Choose an empty folder to install AstralParty.Toys.', mbError, MB_OK);
      Result := False; Exit;
    end;
    if MsgBox(
      'An existing AstralParty.Toys installation or portable copy was detected in:' + #13#10 +
      Directory + #13#10#13#10 +
      'To avoid runtime file conflicts (for example between self-contained and framework-dependent builds), Setup will DELETE ALL existing files and subfolders in this folder before installing the new version.' + #13#10#13#10 +
      'CesiumLoader / mods in your game folder, app settings, and replays/skins in Documents\AstralPartyReplays will NOT be deleted.' + #13#10#13#10 +
      'Continue and clear this folder?',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then
    begin
      Result := False; Exit;
    end;
    ShouldClearTargetDir := True;
  end;
  if not ForceDirectories(Directory) then begin
    MsgBox('This folder cannot be created with your current permissions. Choose another folder, or run Setup with the appropriate permissions.', mbError, MB_OK);
    Result := False; Exit;
  end;
  Probe := GenerateUniqueName(AddBackslash(Directory), '.toys-write-check.tmp');
  Result := SaveStringToFile(Probe, 'AstralParty.Toys installer permission check', False);
  if Result then Result := DeleteFile(Probe);
  if not WasPresent then RemoveDir(Directory);
  if not Result then
    MsgBox('This folder cannot be written to or cleaned up with your current permissions. Choose another folder.', mbError, MB_OK);
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  S: String;
begin
  S := '';
  if MemoUserInfoInfo <> '' then S := S + MemoUserInfoInfo + NewLine + NewLine;
  if MemoDirInfo <> '' then S := S + MemoDirInfo + NewLine + NewLine;
  if ShouldClearTargetDir or (DirExists(WizardDirValue) and not IsDirectoryEmpty(WizardDirValue)) then
    S := S + 'Directory cleanup:' + NewLine + Space + 'All existing files and subfolders in ' + WizardDirValue + ' will be deleted before installing.' + NewLine + NewLine;
  if MemoTypeInfo <> '' then S := S + MemoTypeInfo + NewLine + NewLine;
  if MemoComponentsInfo <> '' then S := S + MemoComponentsInfo + NewLine + NewLine;
  if MemoGroupInfo <> '' then S := S + MemoGroupInfo + NewLine + NewLine;
  if MemoTasksInfo <> '' then S := S + MemoTasksInfo + NewLine + NewLine;
  Result := S;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Directory: String;
begin
  { Silent installs skip the wizard page above, so check again here: the target
    folder must be empty unless it is a verified non-protected existing Toys install.
    Actual cleanup happens in CurStepChanged(ssInstall) after CloseApplications. }
  Result := '';
  Directory := WizardDirValue;
  if IsProtectedDirectory(Directory) then
  begin
    ShouldClearTargetDir := False;
    Result := 'AstralParty.Toys cannot be installed directly into a system or user root folder. Choose a dedicated empty subfolder instead.';
    Exit;
  end;
  if DirExists(Directory) and not IsDirectoryEmpty(Directory) then
  begin
    if (not IsProtectedDirectory(Directory)) and IsExistingToysInstall(Directory) then
      ShouldClearTargetDir := True
    else if (not WizardSilent) and ShouldClearTargetDir and IsClearableToysDirectory(Directory) then
      ShouldClearTargetDir := True
    else
    begin
      ShouldClearTargetDir := False;
      Result := 'The selected folder is not empty. Choose an empty folder to install AstralParty.Toys.';
    end;
  end
  else
    ShouldClearTargetDir := False;
end;

function ClearDirectoryContents(const Directory: String; var FailedPath: String): Boolean;
var
  FindRec: TFindRec;
  ItemPath: String;
begin
  Result := True;
  FailedPath := '';
  if FindFirst(AddBackslash(Directory) + '*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
        begin
          ItemPath := AddBackslash(Directory) + FindRec.Name;
          if (FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
          begin
            if not DelTree(ItemPath, True, True, True) then
            begin
              FailedPath := ItemPath;
              Result := False;
              Exit;
            end;
          end
          else
          begin
            if not DeleteFile(ItemPath) then
            begin
              FailedPath := ItemPath;
              Result := False;
              Exit;
            end;
          end;
        end;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  TargetDir, FailedPath: String;
begin
  if CurStep <> ssInstall then Exit;
  if not ShouldClearTargetDir then Exit;
  TargetDir := WizardDirValue;
  if not DirExists(TargetDir) then Exit;
  if IsProtectedDirectory(TargetDir) then
  begin
    SuppressibleMsgBox('Refusing to clear protected directory: ' + TargetDir, mbCriticalError, MB_OK, IDOK);
    Abort;
  end;
  if not ClearDirectoryContents(TargetDir, FailedPath) then
  begin
    SuppressibleMsgBox(
      'Failed to clear existing file or folder before upgrading:' + #13#10 +
      FailedPath + #13#10#13#10 +
      'Please close any running AstralParty.Toys processes or tools locking this folder and try again.',
      mbCriticalError, MB_OK, IDOK);
    Abort;
  end;
end;

function InitializeUninstall(): Boolean;
begin
  if UninstallSilent then begin Result := True; Exit; end;
  Result := MsgBox('Uninstalling AstralParty.Toys will NOT remove CesiumLoader (the Mod loader) or mods from your game folder.' + #13#10#13#10 + 'To remove the Mod loader, cancel now and remove it from the Mods page in Toys first.' + #13#10#13#10 + 'Your settings, replays, and skins will also be kept.' + #13#10#13#10 + 'Continue uninstalling Toys?', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
end;
