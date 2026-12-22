param (
    [Parameter(Mandatory)] [string] $Executable,
    [string] $Fixture = 'fixtures/bilingual.md'
)

$ErrorActionPreference = 'Stop'
$binary = Get-Item -LiteralPath $Executable
$document = (Resolve-Path -LiteralPath $Fixture).Path
$before = (Get-FileHash -LiteralPath $document).Hash
$arguments = '--new-window "' + $document + '"'
$app = Start-Process -FilePath $binary.FullName -WorkingDirectory $binary.DirectoryName -ArgumentList $arguments -PassThru

try {
    if (!$app.WaitForInputIdle(15000)) { throw 'The desktop app did not reach its message loop' }
    Start-Sleep -Seconds 3
    if ($app.HasExited) { throw "The desktop app exited with $($app.ExitCode)" }
    if ((Get-FileHash -LiteralPath $document).Hash -ne $before) { throw 'Opening the Markdown fixture changed it' }

    $os = Get-CimInstance Win32_OperatingSystem
    Write-Output "Launched $($binary.Name) on $($os.Caption) $($os.Version). The fixture bytes were unchanged."
    Get-Item "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue |
        ForEach-Object { Write-Output "WebView2 $($_.VersionInfo.ProductVersion)" }
} finally {
    if (!$app.HasExited -and (!$app.CloseMainWindow() -or !$app.WaitForExit(5000))) { $app.Kill() }
}
