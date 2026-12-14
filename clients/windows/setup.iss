[Setup]
AppId={{990B2AB6-4D0F-410F-9ACC-FF715C966197}
AppName=Personal Workspace
AppVersion=1.1.0
DefaultDirName={localappdata}\Programs\Personal Workspace
DefaultGroupName=Personal Workspace
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\Personal Workspace.exe
OutputDir=dist
OutputBaseFilename=Personal-Workspace-Windows-x64-Setup
SetupIconFile=workspace.ico
Compression=lzma2
WizardStyle=modern
[Files]
Source: "publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\Personal Workspace"; Filename: "{app}\Personal Workspace.exe"
