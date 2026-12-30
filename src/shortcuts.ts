// The native menu advertises these bindings. Handle keys delivered directly to
// the webview too, including when a non-Latin input layout is active.
export const bindings = [
  ['new', 'New document', 'N'],
  ['newWindow', 'New window', 'Shift+N'],
  ['open', 'Open file', 'O'],
  ['save', 'Save', 'S'],
  ['saveAs', 'Save as', 'Shift+S'],
  ['find', 'Find', 'F'],
  ['findNext', 'Next match', 'F3'],
  ['findPrevious', 'Previous match', 'Shift+F3'],
  ['replace', 'Find and replace', 'H'],
  ['goTo', 'Go to line', 'G'],
  ['dateTime', 'Insert time and date', 'F5'],
  ['collapseLines', 'Collapse blank lines', 'Shift+C'],
  ['insertLines', 'Insert blank lines', 'Shift+Enter'],
  ['searchWeb', 'Search Google', 'E'],
  ['plainPaste', 'Paste plain text', 'Shift+V'],
  ['preview', 'Toggle Markdown preview', 'Shift+M'],
  ['refreshPreview', 'Refresh preview', 'Shift+R'],
  ['strong', 'Bold', 'B'],
  ['emphasis', 'Italic', 'I'],
  ['strongEmphasis', 'Bold italic', 'Shift+B'],
  ['codeBlock', 'Code block', 'Shift+K'],
  ['insertLink', 'Insert link', 'K'],
  ...Array.from({ length: 6 }, (_, i) => ['h' + (i + 1), 'Heading ' + (i + 1), String(i + 1)]),
  ['lineNumbers', 'Line numbers', 'Shift+L'],
  ['wordIndex', 'Word index', 'Shift+W'],
  ['zoomIn', 'Increase type size', '+'],
  ['zoomOut', 'Decrease type size', '-'],
  ['zoomReset', 'Reset type size', '0'],
  ['fullscreen', 'Full screen', 'F11'],
  ['layout1', 'First keyboard layout', ','],
  ['layout2', 'Second keyboard layout', '.'],
  ['shortcuts', 'Keyboard shortcuts', '/'],
];

const bare = (key: string) => /\bF[35]$/.test(key);
const commands = new Map(bindings.map(([action, , key]) => [key, action]));
export function shortcutLabel(action: string, mac: boolean) {
  if (action === 'fullscreen') return mac ? 'Ctrl+Cmd+F' : 'F11';
  const key = bindings.find(([id]) => id === action)?.[2];
  if (!key) return '';
  if (bare(key)) return key;
  return (mac && !action.startsWith('layout') ? 'Cmd+' : 'Ctrl+') + key;
}

type Key = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;
export function shortcut(event: Key, mac: boolean): string | undefined {
  if (mac && event.ctrlKey && event.metaKey && !event.altKey && !event.shiftKey
      && (event.key.toLowerCase() === 'f' || (!/^[\x20-\x7e]$/.test(event.key) && event.code === 'KeyF'))) return 'fullscreen';
  if (!mac && event.key === 'F11' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) return 'fullscreen';
  if (event.altKey || (event.ctrlKey && event.metaKey)) return;
  if (!event.ctrlKey && !event.metaKey) {
    if (event.key === 'Insert' && event.shiftKey) return 'plainPaste';
    if (event.key === 'F3') return event.shiftKey ? 'findPrevious' : 'findNext';
    if (event.key === 'F5' && !event.shiftKey) return 'dateTime';
    return;
  }
  // Function-key bindings are standalone; modifiers must not fall through to the command map.
  if (/^F\d+$/.test(event.key)) return;
  const primary = mac ? event.metaKey : event.ctrlKey;
  let key = event.key;
  // Respect remapped Latin keyboards. Fall back to physical keys for Tamil.
  if (key !== 'Enter' && !/^[\x20-\x7e]$/.test(key)) {
    if (/^(Key[A-Z]|Digit\d)$/.test(event.code)) key = event.code.slice(-1);
    else if (event.code === 'Comma') key = ',';
    else if (event.code === 'Period') key = '.';
    else if (event.code === 'Slash') key = '/';
    else return;
  }
  if (!event.shiftKey && (key === ',' || key === '.')) return event.ctrlKey ? commands.get(key) : undefined;
  if (!primary) return;
  if (key === '=' || key === '+') return 'zoomIn';
  if (key === '-' || key === '_') return 'zoomOut';
  const normalized = key.length === 1 ? key.toUpperCase() : key;
  const match = commands.get((event.shiftKey ? 'Shift+' : '') + normalized);
  // Some keyboard layouts require Shift to produce digits or '/'.
  return match ?? (event.shiftKey && /^[1-6/]$/.test(key) ? commands.get(normalized) : undefined);
}

// A non-Latin layout can produce a non-Latin key even for a physical menu key.
export function windowsMenuKey(event: Key): string | undefined {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  let key = event.key.toLowerCase();
  if (!/^[\x20-\x7e]$/.test(event.key) && /^Key[A-Z]$/.test(event.code)) key = event.code.slice(-1).toLowerCase();
  return /^[femovsh]$/.test(key) ? key : undefined;
}
