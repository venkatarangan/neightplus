import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { shortcut, shortcutLabel } from './shortcuts.ts';

const ctrl = { ctrlKey: true, altKey: false, metaKey: false, shiftKey: false, code: 'KeyS', key: 's' };

test('every advertised native editor accelerator also works in the focused webview', () => {
  const menu = readFileSync(new URL('../src-tauri/src/menu.rs', import.meta.url), 'utf8');
  const entries = menu.matchAll(/[AC]\(\s*"(\w+)",\s*"[^"]+",\s*"([^"]+)"/g);
  let tested = 0;
  for (const [, id, binding] of entries) {
    if (id === 'quit' || id === 'fullscreen') continue; // lifecycle is native; fullscreen has platform-specific entries below
    for (const mac of [true, false]) {
      const primary = binding.includes('CmdOrCtrl');
      const key = binding.split('+').at(-1)!;
      const input = { ...ctrl, ctrlKey: primary && !mac, metaKey: primary && mac,
        shiftKey: binding.includes('Shift'), key, code: '' };
      assert.equal(shortcut(input, mac), id, binding);
      assert.equal(shortcutLabel(id, mac), binding.replace('CmdOrCtrl', mac ? 'Cmd' : 'Ctrl'));
    }
    tested++;
  }
  assert.ok(tested >= 20);
});

test('non-Latin layouts use physical positions, Latin layouts respect remapping', () => {
  assert.equal(shortcut({ ...ctrl, key: 'ச' }, false), 'save');
  assert.equal(shortcut({ ...ctrl, key: 'ச', shiftKey: true }, false), 'saveAs');
  assert.equal(shortcut({ ...ctrl, key: 'b' }, false), 'strong');
  assert.equal(shortcut({ ...ctrl, key: '௧', code: 'Digit1' }, false), 'h1');
  assert.equal(shortcut({ ...ctrl, key: 'ச', code: 'KeyC', shiftKey: true }, false), 'collapseLines');
});

test('the shortcut guide matches platform bindings and keeps macOS layout switching on Control', () => {
  for (const mac of [true, false]) {
    const primary = mac ? 'Cmd' : 'Ctrl';
    const event = { ...ctrl, ctrlKey: !mac, metaKey: mac };
    assert.equal(shortcutLabel('save', mac), primary + '+S');
    assert.equal(shortcutLabel('shortcuts', mac), primary + '+/');
    assert.equal(shortcutLabel('collapseLines', mac), primary + '+Shift+C');
    assert.equal(shortcutLabel('insertLines', mac), primary + '+Shift+Enter');
    assert.equal(shortcut({ ...event, key: '/', code: 'Slash' }, mac), 'shortcuts');
    assert.equal(shortcut({ ...event, key: 'Enter', code: 'Enter' }, mac), undefined);
    assert.equal(shortcut({ ...event, key: 'Enter', code: 'NumpadEnter', shiftKey: true }, mac), 'insertLines');
    for (const [action, key, code] of [['layout1', ',', 'Comma'], ['layout2', '.', 'Period']]) {
      assert.equal(shortcutLabel(action, mac), 'Ctrl+' + key);
      assert.equal(shortcut({ ...ctrl, key, code }, mac), action);
      assert.equal(shortcut({ ...ctrl, key, code, ctrlKey: false, metaKey: true }, mac), undefined);
    }
  }
});

test('leave native text edits and alternate modifiers alone', () => {
  for (const key of ['a', 'c', 'v', 'x', 'z', 'y', 'Tab', 'ArrowLeft']) {
    assert.equal(shortcut({ ...ctrl, key, code: '' }, false), undefined);
  }
  assert.equal(shortcut({ ...ctrl, altKey: true }, false), undefined);
  assert.equal(shortcut({ ...ctrl, metaKey: true }, false), undefined);
  assert.equal(shortcut(ctrl, true), undefined);
  assert.equal(shortcut({ ...ctrl, ctrlKey: false, shiftKey: true, key: 'F3' }, false), 'findPrevious');
  assert.equal(shortcut({ ...ctrl, key: '+', shiftKey: true }, false), 'zoomIn');
});

test('full screen uses the browser shortcut for each desktop platform', () => {
  const menu = readFileSync(new URL('../src-tauri/src/menu.rs', import.meta.url), 'utf8');
  assert.match(menu, /A\("fullscreen", "Full Screen", "Control\+Super\+F"\)/);
  assert.match(menu, /A\("fullscreen", "Full Screen", "F11"\)/);
  assert.equal(shortcutLabel('fullscreen', false), 'F11');
  assert.equal(shortcutLabel('fullscreen', true), 'Ctrl+Cmd+F');
  assert.equal(shortcut({ ...ctrl, key: 'F11', code: 'F11', ctrlKey: false }, false), 'fullscreen');
  assert.equal(shortcut({ ...ctrl, key: 'F11', code: 'F11', ctrlKey: false }, true), undefined);
  assert.equal(shortcut({ ...ctrl, key: 'f', code: 'KeyF', metaKey: true }, true), 'fullscreen');
  assert.equal(shortcut({ ...ctrl, key: 'க', code: 'KeyF', metaKey: true }, true), 'fullscreen');
  assert.equal(shortcut({ ...ctrl, key: 'f', code: 'KeyF', metaKey: true }, false), undefined);
});
