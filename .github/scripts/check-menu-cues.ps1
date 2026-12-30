param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NativeMenuTest {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetMenuItemRect(IntPtr h, IntPtr menu, uint item, out RECT rect);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetMenuStringW(IntPtr menu, uint item, StringBuilder text, int max, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr menu, int item);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool ModifyMenuW(IntPtr menu, uint item, uint flags, UIntPtr id, string text);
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
    $menu = [IntPtr]::Zero
    for ($attempt = 0; $attempt -lt 30 -and $menu -eq [IntPtr]::Zero; $attempt++) {
        $menu = [NativeMenuTest]::GetMenu($hwnd)
        if ($menu -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 500 }
    }
    $label = [System.Text.StringBuilder]::new(200)
    [void][NativeMenuTest]::GetMenuStringW($menu, 0, $label, 200, 0x400)
    Write-Output "Native first menu label: $label"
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
    [NativeMenuTest]::SendMessageW($hwnd, 0x104, [IntPtr]0x12, [IntPtr]0x00380001) | Out-Null
    [NativeMenuTest]::DrawMenuBar($hwnd) | Out-Null
    Start-Sleep -Milliseconds 500
    $replayed = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-replayed.png')
    $replayDiff = 0
    for ($y = 0; $y -lt $base.Height; $y++) { for ($x = 0; $x -lt $base.Width; $x++) {
        if ($base.GetPixel($x,$y).ToArgb() -ne $replayed.GetPixel($x,$y).ToArgb()) { $replayDiff++ }
    }}
    Write-Output "Native system-key replay changed pixels=$replayDiff."
    $sub = [NativeMenuTest]::GetSubMenu($menu, 0)
    if (![NativeMenuTest]::ModifyMenuW($menu, 0, 0x410, [UIntPtr]$sub.ToInt64(), "&F$([char]0x0332)ile")) { throw 'Could not change diagnostic menu label.' }
    [NativeMenuTest]::DrawMenuBar($hwnd) | Out-Null
    Start-Sleep -Milliseconds 500
    $combined = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-combining.png')
    $combinedDiff = 0
    for ($y = 0; $y -lt $base.Height; $y++) { for ($x = 0; $x -lt $base.Width; $x++) {
        if ($base.GetPixel($x,$y).ToArgb() -ne $combined.GetPixel($x,$y).ToArgb()) { $combinedDiff++ }
    }}
    Write-Output "Combining underline changed pixels=$combinedDiff."
    $base.Dispose(); $held.Dispose(); $replayed.Dispose(); $combined.Dispose()
    Write-Output "Menu capture $($rect.Right-$rect.Left)x$($rect.Bottom-$rect.Top); colors=$($distinct.Count); UI state=$stateBefore -> $stateAfter; changed pixels=$diff."
    if ($distinct.Count -lt 4) { throw 'The menu capture is blank; an interactive visible Windows desktop is required.' }
    if ($diff -lt 2) { throw 'Holding Alt did not visibly change the File menu access-key cue.' }
} finally {
    if ($altDown) { [NativeMenuTest]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero) }
    if (!$app.HasExited) { $app.Kill() }
}
