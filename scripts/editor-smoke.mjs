// Run after `npm run build`. This exercises the built webview with a mocked Tauri bridge.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } });
let browser;
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/`;
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const fullscreenKey = process.platform === 'darwin' ? 'Control+Meta+f' : 'F11';
  const launch = process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: process.platform === 'win32' ? 'msedge' : 'chrome' };
  browser = await chromium.launch({ ...launch, headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    let callback = 0;
    window.calls = [];
    window.files = [];
    window.fullscreenState = false;
    window.__TAURI_INTERNALS__ = {
      transformCallback() { return ++callback; }, unregisterCallback() {},
      async invoke(command, args) {
        window.calls.push({ command, args });
        if (command === 'plugin:event|listen') return 1;
        if (command === 'fullscreen') {
          if (typeof args?.enabled === 'boolean') window.fullscreenState = args.enabled;
          return window.fullscreenState;
        }
        if (command === 'pick') return window.files.shift() ?? null;
        if (command === 'save') return { id: 1, name: 'notes.md', text: args.request.text, mixed: false };
        if (command === 'rename_document') {
          if (window.failRename) throw new Error('Rename failed');
          return { id: args.id + 1, name: args.name };
        }
        return null;
      },
    };
  });
  if (process.platform === 'linux') await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' });
  });
  await page.goto(url);
  const editor = page.locator('#editor');
  await editor.waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.calls.some(call => call.command === 'editor_ready'));
  if (process.platform !== 'darwin') {
    await editor.focus();
    await page.keyboard.press('Alt+f');
    await page.waitForFunction(() => window.calls.some(call => call.command === 'open_menu' && call.args.key === 'f'));
    await page.keyboard.press('F10');
    const cueCount = await page.evaluate(() => window.calls.filter(call => call.command === 'open_menu' && call.args.key === 'cues').length);
    await page.keyboard.down('Alt');
    await page.waitForFunction(count => window.calls.filter(call => call.command === 'open_menu' && call.args.key === 'cues').length === count + 1, cueCount);
    assert.equal(await page.evaluate(() => window.calls.filter(call => call.command === 'open_menu' && call.args.key === '').length), 1, 'Alt reveals menu cues while held');
    await page.keyboard.up('Alt');
    await page.waitForFunction(() => window.calls.filter(call => call.command === 'open_menu' && call.args.key === '').length === 2);
    await page.keyboard.press('Control+f');
    await page.waitForFunction(() => window.calls.some(call => call.command === 'open_menu' && call.args.key === 'hide_cues'));
    const findInput = page.locator('#find-text');
    await findInput.focus();
    const prevented = await findInput.evaluate(input => !input.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, bubbles: true, cancelable: true })));
    assert.equal(prevented, false, 'editor formatting shortcuts do not consume input field shortcuts');
    await page.keyboard.down('Alt');
    await page.keyboard.press('Escape');
    await page.keyboard.up('Alt');
    assert.equal(await page.evaluate(() => window.calls.filter(call => call.command === 'open_menu' && call.args.key === '').length), 2, 'Alt+Escape does not activate the menu');
  }
  await editor.fill('தமிழ் in fullscreen');
  await page.keyboard.press(`${mod}+Shift+l`);
  await page.locator('#gutter').waitFor({ state: 'visible' });
  await page.keyboard.press(`${mod}+f`);
  assert.equal(await page.locator('#find-panel').isVisible(), true);
  await page.keyboard.press(fullscreenKey);
  await page.waitForFunction(() => document.body.hasAttribute('data-fullscreen'));
  assert.equal(await page.locator('#find-panel').isHidden(), true);
  assert.equal(await page.locator('.toolbar').isVisible(), false);
  assert.equal(await page.locator('footer').isVisible(), false);
  assert.equal(await page.locator('#gutter').isVisible(), false);
  assert.equal(await editor.inputValue(), 'தமிழ் in fullscreen');
  await page.mouse.move(300, 2);
  await page.locator('.toolbar').waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.calls.some(call => call.command === 'fullscreen' && call.args.menu === true));
  await page.waitForFunction(() => !document.body.hasAttribute('data-fullscreen-top'), null, { timeout: 5000 });
  const viewport = page.viewportSize();
  await page.mouse.move(300, viewport.height - 2);
  await page.locator('footer').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.body.hasAttribute('data-fullscreen-bottom'), null, { timeout: 5000 });
  await editor.focus();
  await page.keyboard.press(fullscreenKey);
  await page.waitForFunction(() => !document.body.hasAttribute('data-fullscreen'));
  assert.equal(await page.locator('.toolbar').isVisible(), true);
  assert.equal(await page.locator('footer').isVisible(), true);
  assert.equal(await page.locator('#gutter').isVisible(), true);
  await editor.focus();
  await page.keyboard.press(`${mod}+Shift+l`);
  await editor.fill('');
  await page.locator('#filename').evaluate(element => { element.textContent = 'தமிழ்'.repeat(25) + '.txt'; });
  const filenameWidth = await page.locator('#filename').evaluate(element => element.getBoundingClientRect().width);
  assert(filenameWidth > 300 && filenameWidth <= 640, 'long Unicode filename can use up to half the window');
  const calls = command => page.evaluate(name => window.calls.filter(call => call.command === name), command);
  const file = (name, text) => ({ id: 1, name, text, mixed: false });
  await page.locator('[data-action="newWindow"]').click();
  await page.waitForFunction(() => window.calls.some(call => call.command === 'new_window'));
  assert.equal((await calls('new_window')).length, 1, 'New window invokes the native command');
  await page.evaluate(f => window.files.push(f), file('notes.md', '# Hello உலகம்\n\nTamil தமிழ்'));
  await editor.focus();
  await page.keyboard.press(`${mod}+o`);
  await page.waitForFunction(() => document.querySelector('#editor').value.includes('உலகம்'));
  assert.equal((await calls('pick')).length, 1, 'Ctrl+O opens a file once');
  await page.keyboard.press(`${mod}+Shift+m`);
  await page.waitForFunction(() => document.querySelector('#preview').textContent.includes('உலகம்'));
  await page.locator('#preview').click({ button: 'right' });
  assert.equal(await page.locator('#context-actions [role=menuitem]').first().textContent(), 'Share…');
  assert.equal(await page.locator('#context-actions').getByRole('menuitem', { name: 'Cut', exact: true }).count(), 0);
  await page.keyboard.press('Escape');
  const filename = page.locator('#filename');
  const rename = page.locator('#rename-form');
  const previewButton = page.locator('[data-action="preview"]');
  const draftText = '# Hello உலகம்\n\nTamil தமிழ் draft';
  await editor.fill(draftText);
  await filename.click();
  assert.equal(await rename.isVisible(), true);
  await page.locator('#rename-name').fill('renamed.txt');
  assert.equal(await page.locator('#rename-type').inputValue(), 'txt');
  await page.evaluate(() => { window.failRename = true; });
  await rename.getByRole('button', { name: 'Rename' }).click();
  await page.locator('#rename-error').waitFor({ state: 'visible' });
  assert.equal(await filename.textContent(), 'notes.md', 'failed rename retains the current file');
  assert.equal(await editor.inputValue(), draftText);
  await page.evaluate(() => { window.failRename = false; });
  await rename.getByRole('button', { name: 'Rename' }).click();
  await page.waitForFunction(() => document.querySelector('#filename').textContent === 'renamed.txt');
  assert.deepEqual((await calls('rename_document')).at(-1).args, { id: 1, name: 'renamed.txt' });
  assert.equal(await previewButton.isDisabled(), true);
  assert.equal(await page.locator('#preview').isHidden(), true);
  assert.equal((await calls('menu_sync')).at(-1).args.markdown, false);
  assert.equal(await editor.inputValue(), draftText, 'rename preserves unsaved editor text');
  assert.equal(await page.locator('#state').textContent(), 'Unsaved changes');
  await filename.click();
  await page.locator('#rename-type').selectOption('md');
  assert.equal(await page.locator('#rename-name').inputValue(), 'renamed.md');
  await rename.getByRole('button', { name: 'Rename' }).click();
  await page.waitForFunction(() => document.querySelector('#filename').textContent === 'renamed.md');
  assert.deepEqual((await calls('rename_document')).at(-1).args, { id: 2, name: 'renamed.md' });
  assert.equal(await previewButton.isEnabled(), true);
  assert.equal((await calls('menu_sync')).at(-1).args.markdown, true);
  await editor.fill('Tamil\n\n\nதமிழ்');
  await page.keyboard.press(`${mod}+Shift+c`);
  assert.equal(await editor.inputValue(), 'Tamil\n\nதமிழ்');
  await editor.fill('Tamil\nதமிழ்');
  await page.keyboard.press(`${mod}+Shift+Enter`);
  assert.equal(await editor.inputValue(), 'Tamil\n\nதமிழ்\n\n');
  await editor.fill('Tamil தமிழ்');
  await page.keyboard.press(`${mod}+s`);
  await page.waitForFunction(() => window.calls.filter(c => c.command === 'save').length === 1);
  await page.keyboard.press(`${mod}+Shift+s`);
  await page.waitForFunction(() => window.calls.filter(c => c.command === 'save').length === 2);
  const saves = await calls('save');
  assert.equal(saves[0].args.request.text, 'Tamil தமிழ்');
  assert.equal(saves[0].args.request.saveAs, false);
  assert.equal(saves[1].args.request.saveAs, true);
  await editor.selectText();
  await page.keyboard.press(`${mod}+b`);
  assert.equal(await editor.inputValue(), '**Tamil தமிழ்**');
  await page.keyboard.press(`${mod}+f`);
  assert.equal(await page.locator('#find-panel').isVisible(), true);
  await page.locator('#find-text').fill('Tamil');
  await page.locator('#find-next').click();
  assert.equal(await editor.evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd)), 'Tamil');
  await page.locator('#close-find').click();
  await editor.evaluate(e => e.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: !navigator.platform.includes('Mac'), metaKey: navigator.platform.includes('Mac'), isComposing: true, bubbles: true, cancelable: true })));
  assert.equal((await calls('save')).length, 2, 'IME composition must not save');
  await page.locator('[data-action="shortcuts"]').click();
  assert.equal(await page.locator('#shortcuts').evaluate(dialog => dialog.scrollTop), 0);
  await page.keyboard.press(`${mod}+s`);
  assert.equal((await calls('save')).length, 2, 'modal dialog must block save');
  const closed = page.evaluate(() => new Promise(resolve => document.querySelector('#shortcuts').addEventListener('close', resolve, { once: true })));
  await page.locator('#shortcuts button').click();
  await closed;
  await editor.focus();
  await page.locator('#more').click();
  assert.deepEqual(await page.locator('#more-actions .popover-heading').allTextContents(), ['File', 'Edit', 'Format', 'Settings', 'Help']);
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('#more-actions [role=menuitem]').nth(1).evaluate(e => e === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#more-actions').isHidden(), true);
  await page.locator('#more').click();
  await page.getByRole('menuitem', { name: 'About NeightPlus' }).click();
  await page.locator('#about').waitFor({ state: 'visible' });
  assert.match(await page.locator('#about-whats-new-title').textContent(), /^What’s new in \d+\.\d+\.\d+$/);
  assert.match(await page.locator('#about').textContent(), /menu access keys are visible when you press Alt/);
  const aboutClosed = page.evaluate(() => new Promise(resolve => document.querySelector('#about').addEventListener('close', resolve, { once: true })));
  await page.locator('#about button[value=close]').click();
  await aboutClosed;
  await editor.focus();
  // Discard the edited document, then replace the preview with a large Markdown document.
  await page.evaluate(f => window.files.push(f), file('large.md', '# Large\n' + 'word '.repeat(40001)));
  await page.keyboard.press(`${mod}+o`);
  const discard = page.getByRole('button', { name: 'Discard' });
  await discard.waitFor({ state: 'visible' });
  await discard.click();
  await page.waitForFunction(() => document.querySelector('#editor').value.length > 200000);
  assert.equal(await page.locator('#preview').innerText(), '', 'stale preview must be cleared');
  await page.waitForFunction(() => document.querySelector('#words').textContent.includes('40002'), null, { timeout: 20000 });
  await editor.fill('');
  await page.keyboard.press(`${mod}+n`);
  await discard.waitFor({ state: 'visible' });
  await discard.click();
  await page.waitForFunction(() => document.querySelector('#filename').textContent === 'Untitled');
  const renameCount = (await calls('rename_document')).length;
  await filename.click();
  await page.locator('#rename-name').fill('draft.md');
  await rename.getByRole('button', { name: 'Rename' }).click();
  await page.waitForFunction(() => document.querySelector('#filename').textContent === 'draft.md');
  assert.equal((await calls('rename_document')).length, renameCount, 'draft rename does not invoke native rename');
  assert.equal(await previewButton.isEnabled(), true);
  assert.equal(await page.locator('#state').textContent(), 'Unsaved changes');
  await page.locator('[data-action="save"]').click();
  await page.waitForFunction(() => window.calls.filter(call => call.command === 'save').length === 3);
  assert.equal((await calls('save')).at(-1).args.request.suggested, 'draft.md');
  assert.deepEqual(errors, []);
  for (const [platform, modifier] of [['MacIntel', 'Cmd'], ['Win32', 'Ctrl']]) {
    const platformPage = await browser.newPage();
    await platformPage.addInitScript(platform => {
      Object.defineProperty(navigator, 'platform', { value: platform });
      window.saves = [];
      window.fullscreenState = false;
      window.__TAURI_INTERNALS__ = {
        transformCallback() { return 1; }, unregisterCallback() {},
        async invoke(command, args) {
          if (command === 'save') window.saves.push(args.request.text);
          if (command === 'fullscreen') {
            if (typeof args?.enabled === 'boolean') window.fullscreenState = args.enabled;
            return window.fullscreenState;
          }
          return command === 'plugin:event|listen' ? 1 : null;
        },
      };
    }, platform);
    await platformPage.goto(url);
    await platformPage.locator('#editor:not([readonly])').fill('Tamil தமிழ்');
    const primary = modifier === 'Cmd' ? 'Meta' : 'Control';
    await platformPage.keyboard.press(`${primary}+s`);
    await platformPage.waitForFunction(() => window.saves.length === 1);
    assert.deepEqual(await platformPage.evaluate(() => window.saves), ['Tamil தமிழ்']);
    await platformPage.keyboard.press(`${primary}+/`);
    await platformPage.locator('#shortcuts').waitFor({ state: 'visible' });
    assert.deepEqual(await platformPage.locator('#bindings h2').allTextContents(), ['File', 'Edit', 'Markdown', 'View', 'Settings', 'Help']);
    const keys = label => platformPage.locator('#bindings section > div').filter({ hasText: label }).locator('kbd').textContent();
    assert.equal(await keys(/^Save(?:Cmd|Ctrl)\+S$/), `${modifier}+S`, `${platform} save shortcut label`);
    assert.equal(await keys('Collapse blank lines'), `${modifier}+Shift+C`);
    assert.equal(await keys('Insert blank lines'), `${modifier}+Shift+Enter`);
    assert.equal(await keys('Full screen'), platform === 'MacIntel' ? 'Ctrl+Cmd+F' : 'F11');
    const fullscreenShortcut = platform === 'MacIntel' ? 'Control+Meta+f' : 'F11';
    await platformPage.keyboard.press(fullscreenShortcut);
    assert.equal(await platformPage.evaluate(() => document.body.hasAttribute('data-fullscreen')), false, 'modal blocks fullscreen');
    await platformPage.locator('#shortcuts').getByRole('button', { name: 'Done' }).click();
    await platformPage.locator('#shortcuts').waitFor({ state: 'hidden' });
    await platformPage.waitForTimeout(200); // Let the dialog close event release the busy guard.
    await platformPage.keyboard.press(fullscreenShortcut);
    await platformPage.waitForFunction(() => document.body.hasAttribute('data-fullscreen'));
    await platformPage.keyboard.press(fullscreenShortcut);
    await platformPage.waitForFunction(() => !document.body.hasAttribute('data-fullscreen'));
    await platformPage.close();
  }
  const sharePage = await browser.newPage();
  await sharePage.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' });
    localStorage.setItem('neightplus.settings.v1', JSON.stringify({ lineNumbers: true }));
    window.isTauri = true;
    window.calls = [];
    window.__TAURI_INTERNALS__ = {
      transformCallback() { return 1; }, unregisterCallback() {},
      async invoke(command, args) { window.calls.push({ command, args }); return command === 'plugin:event|listen' ? 1 : null; },
    };
  });
  await sharePage.goto(url);
  const shareEditor = sharePage.locator('#editor');
  const share = async () => {
    await sharePage.locator('#gutter').click({ button: 'right' });
    assert.equal(await sharePage.locator('#context-actions [role=menuitem]').first().textContent(), 'Share…');
    assert.deepEqual(await sharePage.locator('#context-actions .popover-heading').allTextContents(), ['Edit', 'Search']);
    await sharePage.locator('#context-actions').getByRole('menuitem', { name: 'Share…', exact: true }).click();
  };
  await shareEditor.fill('a'.repeat(50000));
  await shareEditor.evaluate(e => e.setSelectionRange(0, 1));
  await share();
  await sharePage.waitForFunction(() => window.calls.some(call => call.command === 'share_text'));
  assert.equal(await sharePage.evaluate(() => window.calls.find(call => call.command === 'share_text').args.text), 'a'.repeat(50000));
  await shareEditor.fill('தமிழ்'.repeat(3334));
  await share();
  await sharePage.waitForFunction(() => document.querySelector('#notice').textContent.includes('50 KB'));
  assert.equal(await sharePage.evaluate(() => window.calls.filter(call => call.command === 'share_text').length), 1);
  await sharePage.locator('.toolbar').click({ button: 'right', position: { x: 4, y: 4 } });
  assert.equal(await sharePage.locator('#context-actions [role=menuitem]').first().textContent(), 'Share…');
  await sharePage.close();
  console.log('Editor smoke test passed.');
} finally {
  if (browser) await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
