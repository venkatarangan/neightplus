param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NativeMenuTest {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO {
        public uint cbSize, flags; public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret; public RECT rcCaret;
    }
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
    [DllImport("user32.dll")] public static extern bool SystemParametersInfoW(uint action, uint param, ref int value, uint flags);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder text, int max);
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
    $alwaysShowCues = 0
    if (![NativeMenuTest]::SystemParametersInfoW(0x100A, 0, [ref]$alwaysShowCues, 0)) { throw 'Could not inspect Windows keyboard cue settings.' }
    if ($alwaysShowCues -ne 0) { throw 'Visual regression test requires always-show keyboard cues to be disabled.' }
    [void][NativeMenuTest]::SetCursorPos(0, 0)
    $menu = [IntPtr]::Zero
    for ($attempt = 0; $attempt -lt 30 -and $menu -eq [IntPtr]::Zero; $attempt++) {
        $menu = [NativeMenuTest]::GetMenu($hwnd)
        if ($menu -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 500 }
    }
    $label = [System.Text.StringBuilder]::new(200)
    [void][NativeMenuTest]::GetMenuStringW($menu, 0, $label, 200, 0x400)
    Write-Output "Native first menu label: $label"
    if ($label.ToString() -ne "&File") { throw "Unexpected initial File menu label: $label" }
    $rect = [NativeMenuTest+RECT]::new()
    if ($menu -eq [IntPtr]::Zero -or ![NativeMenuTest]::GetMenuItemRect($hwnd, $menu, 0, [ref]$rect)) { throw 'Could not locate the File menu.' }
    [NativeMenuTest]::SendMessageW($hwnd, 0x127, [IntPtr](1 -bor (2 -shl 16)), [IntPtr]::Zero) | Out-Null
    [NativeMenuTest]::DrawMenuBar($hwnd) | Out-Null
    Start-Sleep -Milliseconds 500
    $stateBefore = [NativeMenuTest]::SendMessageW($hwnd, 0x129, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64()
    $base = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-before.png')
    [NativeMenuTest]::keybd_event(0x12, 0x38, 0, [UIntPtr]::Zero); $altDown = $true
    Start-Sleep -Seconds 2
    $processIdValue = [uint32]0
    $thread = [NativeMenuTest]::GetWindowThreadProcessId($hwnd, [ref]$processIdValue)
    $gui = [NativeMenuTest+GUITHREADINFO]::new(); $gui.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($gui)
    if (![NativeMenuTest]::GetGUIThreadInfo($thread, [ref]$gui) -or ($gui.flags -band 4) -ne 0) { throw 'Menu unexpectedly opened while Alt was held.' }
    $stateAfter = [NativeMenuTest]::SendMessageW($hwnd, 0x129, [IntPtr]::Zero, [IntPtr]::Zero).ToInt64()
    $held = Capture-MenuItem $rect (Join-Path $env:RUNNER_TEMP 'menu-alt.png')
    $diff = 0; $distinct = [System.Collections.Generic.HashSet[int]]::new()
    for ($y = 0; $y -lt $base.Height; $y++) { for ($x = 0; $x -lt $base.Width; $x++) {
        $a = $base.GetPixel($x,$y).ToArgb(); $b = $held.GetPixel($x,$y).ToArgb()
        [void]$distinct.Add($a); if ($a -ne $b) { $diff++ }
    }}
    $heldLabel = [System.Text.StringBuilder]::new(200)
    [void][NativeMenuTest]::GetMenuStringW($menu, 0, $heldLabel, 200, 0x400)
    Write-Output "File menu label while Alt held: $heldLabel"
    if (!$heldLabel.ToString().Contains([char]0x0332)) { throw 'Alt did not add the visible File access-key underline.' }
    $base.Dispose(); $held.Dispose()
    Write-Output "Menu capture $($rect.Right-$rect.Left)x$($rect.Bottom-$rect.Top); colors=$($distinct.Count); UI state=$stateBefore -> $stateAfter; changed pixels=$diff."
    if ($distinct.Count -lt 4) { throw 'The menu capture is blank; an interactive visible Windows desktop is required.' }
    if ($diff -lt 2) { throw 'Holding Alt did not visibly change the File menu access-key cue.' }
    [NativeMenuTest]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero); $altDown = $false
    Start-Sleep -Milliseconds 800
    [NativeMenuTest]::keybd_event(0x1b, 0, 0, [UIntPtr]::Zero)
    [NativeMenuTest]::keybd_event(0x1b, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 800
    $restored = [System.Text.StringBuilder]::new(200)
    [void][NativeMenuTest]::GetMenuStringW($menu, 0, $restored, 200, 0x400)
    if ($restored.ToString() -ne $label.ToString()) { throw 'File menu label was not restored after Escape.' }
    [NativeMenuTest]::keybd_event(0x12, 0x38, 0, [UIntPtr]::Zero); $altDown = $true
    [NativeMenuTest]::keybd_event(0x46, 0, 0, [UIntPtr]::Zero)
    [NativeMenuTest]::keybd_event(0x46, 0, 2, [UIntPtr]::Zero)
    [NativeMenuTest]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero); $altDown = $false
    Start-Sleep -Seconds 2
    if (![NativeMenuTest]::GetGUIThreadInfo($thread, [ref]$gui)) { throw 'Could not inspect native menu state.' }
    Write-Output "Alt+F GUI flags=$($gui.flags), menu owner=$($gui.hwndMenuOwner)."
    if (($gui.flags -band 4) -eq 0 -or ([NativeMenuTest]::GetMenuState($menu, 0, 0x400) -band 0x80) -eq 0) { throw 'Alt+F did not open the File menu.' }
    [NativeMenuTest]::keybd_event(0x53, 0, 0, [UIntPtr]::Zero)
    [NativeMenuTest]::keybd_event(0x53, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Seconds 2
    if (![NativeMenuTest]::GetGUIThreadInfo($thread, [ref]$gui)) { throw 'Could not inspect native menu state after Save.' }
    if (($gui.flags -band 4) -ne 0) { throw 'File, S did not activate an item and exit the native menu.' }
    $dialog = [NativeMenuTest]::GetForegroundWindow()
    $dialogPid = [uint32]0
    [void][NativeMenuTest]::GetWindowThreadProcessId($dialog, [ref]$dialogPid)
    $dialogClass = [System.Text.StringBuilder]::new(256)
    [void][NativeMenuTest]::GetClassNameW($dialog, $dialogClass, 256)
    Write-Output "After File, S: foreground class=$dialogClass, process=$dialogPid."
    if ($dialog -eq $hwnd -or $dialogPid -ne $processIdValue -or $dialogClass.ToString() -ne '#32770') { throw 'File, S did not open the Save As dialog.' }
    $restored = [System.Text.StringBuilder]::new(200)
    [void][NativeMenuTest]::GetMenuStringW($menu, 0, $restored, 200, 0x400)
    if ($restored.ToString() -ne $label.ToString()) { throw 'File menu label was not restored after Save selection.' }
    Write-Output 'Alt+F, S opened Save As and menu cues were restored.'
} finally {
    if ($altDown) { [NativeMenuTest]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero) }
    if (!$app.HasExited) { $app.Kill() }
}
