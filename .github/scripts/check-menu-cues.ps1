param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class NativeMenuTest {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetMenuItemRect(IntPtr h, IntPtr menu, uint item, out RECT rect);
    [DllImport("user32.dll")] public static extern uint GetMenuState(IntPtr menu, uint item, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool DrawMenuBar(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
}
'@
function Capture-MenuItem($rect, $path) {
    $bitmap = [System.Drawing.Bitmap]::new($rect.Right - $rect.Left, $rect.Bottom - $rect.Top)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try { $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size); $bitmap.Save($path) }
    finally { $graphics.Dispose() }
    return $bitmap
}
$app = Start-Process -FilePath (Resolve-Path $Executable).Path -ArgumentList '--new-window' -PassThru
$altDown = $false
try {
    if (!$app.WaitForInputIdle(15000)) { throw 'Application did not enter its message loop.' }
    Start-Sleep -Seconds 5
    $app.Refresh(); $hwnd = $app.MainWindowHandle
    if ($hwnd -eq [IntPtr]::Zero -or ![NativeMenuTest]::SetForegroundWindow($hwnd)) { throw 'An interactive Windows desktop is required to focus the application.' }
    Start-Sleep -Seconds 1
    if ([NativeMenuTest]::GetForegroundWindow() -ne $hwnd) { throw 'The app did not acquire foreground focus; an unlocked interactive desktop is required.' }
    $menu = [NativeMenuTest]::GetMenu($hwnd)
    $rect = [NativeMenuTest+RECT]::new()
    if ($menu -eq [IntPtr]::Zero -or ![NativeMenuTest]::GetMenuItemRect($hwnd, $menu, 0, [ref]$rect)) { throw 'Could not locate the File menu.' }
    [NativeMenuTest]::SendMessageW($hwnd, 0x127, [IntPtr](1 -bor (2 -shl 16)), [IntPtr]::Zero) | Out-Null
    [NativeMenuTest]::DrawMenuBar($hwnd) | Out-Null
    Start-Sleep -Milliseconds 500
    $stateBefore = [NativeMenuTest]::SendMessageW($hwnd, 0x129, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64()
    $base = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-before.png')
    [NativeMenuTest]::keybd_event(0x12, 0x38, 0, [UIntPtr]::Zero); $altDown = $true
    Start-Sleep -Seconds 2
    $stateAfter = [NativeMenuTest]::SendMessageW($hwnd, 0x129, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64()
    $held = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-alt.png')
    $diff = 0; $distinct = [System.Collections.Generic.HashSet[int]]::new()
    for ($y = 0; $y -lt $base.Height; $y++) { for ($x = 0; $x -lt $base.Width; $x++) {
        $a = $base.GetPixel($x,$y).ToArgb(); $b = $held.GetPixel($x,$y).ToArgb()
        [void]$distinct.Add($a); if ($a -ne $b) { $diff++ }
    }}
    $base.Dispose(); $held.Dispose()
    Write-Output "Menu capture $($rect.Right-$rect.Left)x$($rect.Bottom-$rect.Top); colors=$($distinct.Count); UI state=$stateBefore -> $stateAfter; changed pixels=$diff."
    if ($distinct.Count -lt 4) { throw 'The menu capture is blank; an interactive visible Windows desktop is required.' }
    if ($diff -lt 2) { throw 'Holding Alt did not visibly change the File menu access-key cue.' }
} finally {
    if ($altDown) { [NativeMenuTest]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero) }
    if (!$app.HasExited) { $app.Kill() }
}
