import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { InstalledPdfFace, PdfVariant } from './pdf-fonts';
import { version } from '../package.json';
import appIcon from '../src-tauri/icons/icon.png?inline';
import { Controller, type Action, type Document, type Draft, type SaveState } from './controller';
import { externalLink, isMarkdown, markdownHtml, type ImageData } from './markdown';
import { Decorations } from './decorations';
import { options, popover } from './options';
import { appearanceSettings, fontSettings, languageSettings, readingSettings, writingFolders, type Keyboards } from './preferences';
import { blankLines, ControlTaps, decodeEscapes, editorMetrics, layoutPair, markdownEdit, modeSettings, readTime, wordAt, type Layout } from './parity';
import {
  DEFAULT_SETTINGS, STATUS_FIELDS, counts, findLiteral, matchesLiteral, offsetForLine,
  position, replaceLiteral, settingsFrom, type Settings,
} from './writing';
import './style.css';

function element<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

let textarea = element<HTMLTextAreaElement>('editor');
const prompt = element<HTMLDialogElement>('prompt');
const goToDialog = element<HTMLDialogElement>('go-to');
const findPanel = element('find-panel');
const findInput = element<HTMLInputElement>('find-text');
const replaceInput = element<HTMLInputElement>('replace-text');
const matchCase = element<HTMLInputElement>('match-case');
const preview = element('preview');
const splitter = element('splitter');
const retry = element<HTMLButtonElement>('retry-save');
const storageKey = 'neightplus.settings.v1';
const projectUrl = 'https://github.com/venkatarangan/neightplus';
const mac = /Mac/.test(navigator.platform);
const fileActions = new Set(['new', 'open', 'save', 'saveAs', 'close', 'quit']);
let settings = loadSettings();
let selection: { start: number; end: number; direction: 'forward' | 'backward' | 'none'; scroll: number } | undefined;
let focusTarget: HTMLElement | null = null;
let composing = false;
let booting = true;
let toolBusy = false;
let deferred: string | undefined;
let titleText = '';
let lastName = '';
let statsTimer: ReturnType<typeof setTimeout> | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let previewTimer: ReturnType<typeof setTimeout> | undefined;
let nextAutoSave = Date.now() + settings.autosave * 60_000;
let zoom = 0;
let currentCounts: { text: string; values: ReturnType<typeof counts>; metrics: ReturnType<typeof editorMetrics> } | undefined;
let scrollTimer: ReturnType<typeof setTimeout> | undefined;
let priorFindFocus: HTMLInputElement = findInput;
let nativeMenu = '';
let images = Object.create(null) as Record<string, ImageData>;
const decorations = new Decorations(() => textarea, () => settings);
const taps = new ControlTaps();
const spacingCodes: Record<string, number> = { spacing12: 1.2, spacing15: 1.5, spacing175: 1.75, spacing20: 2, spacing30: 3 };
const markdownActions = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'unordered', 'ordered', 'checkbox', 'emphasis',
  'strong', 'strongEmphasis', 'highlight', 'strike', 'quote', 'codeBlock', 'rule', 'table']);


function loadSettings(): Settings {
  try { return settingsFrom(JSON.parse(localStorage.getItem(storageKey) ?? 'null')); }
  catch { return { ...DEFAULT_SETTINGS }; }
}

function applySettings() {
  const root = document.documentElement;
  root.dataset.appearance = settings.appearance;
  const font = settings.font === 'System' ? 'system-ui' : JSON.stringify(settings.font);
  root.style.setProperty('--paper-font', `${font}, "Tamil Sangam MN", "Nirmala UI", Latha, sans-serif`);
  root.style.setProperty('--text-size', `${Math.max(6, Math.min(100, settings.size + zoom))}px`);
  root.style.setProperty('--font-weight', String(settings.weight));
  root.style.setProperty('--font-style', settings.italic ? 'italic' : 'normal');
  root.style.setProperty('--custom-background', settings.background);
  root.style.setProperty('--custom-foreground', settings.foreground);
  root.style.setProperty('--margin', `${settings.margin}%`);
  root.style.setProperty('--leading', String(settings.spacing));
  textarea.wrap = settings.wrap ? 'soft' : 'off';
  textarea.toggleAttribute('data-hide-scrollbar', settings.autoHideScrollbar);
  document.getElementById('gutter')!.hidden = !settings.lineNumbers;
  scheduleStats();
  syncMenu();
}

function syncMenu() {
  const checked = ['wrap', 'resume', 'lineNumbers', 'wordIndex', 'autoHideScrollbar', 'partialWords']
    .filter(key => settings[key as 'wrap']);
  checked.push('auto' + settings.autosave);
  const spacing = Object.entries(spacingCodes).find(([, value]) => value === settings.spacing)?.[0];
  if (spacing) checked.push(spacing);
  for (const flag of STATUS_FIELDS) if (settings.status[flag]) checked.push('status' + flag);
  if (!preview.hidden) checked.push('preview');
  const markdown = isMarkdown(lastName);
  const state = JSON.stringify([checked, markdown]);
  if (nativeMenu === state) return;
  nativeMenu = state;
  void invoke('menu_sync', { checked, markdown }).catch(() => { nativeMenu = ''; });
}

function persist(next: Settings) {
  const prev = settings;
  localStorage.setItem(storageKey, JSON.stringify(next));
  settings = next;
  applySettings();
  if (prev.autosave !== next.autosave) nextAutoSave = Date.now() + next.autosave * 60_000;
  if (prev.resume !== next.resume) void invoke('configure_resume', { enabled: next.resume }).catch(notice);
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function notice(error: unknown) {
  const label = element('notice');
  label.textContent = message(error);
  label.title = label.textContent;
  label.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { label.hidden = true; }, 7000);
}

function waitForClose(dialog: HTMLDialogElement, fallback = 'cancel') {
  dialog.returnValue = fallback;
  return new Promise<string>(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

function ask(heading: string, text: string, choices: [string, string][]) {
  element('prompt-title').textContent = heading;
  element('prompt-body').textContent = text;
  prompt.querySelector('.choices')!.replaceChildren(...choices.map(([value, label]) => {
    const button = document.createElement('button');
    button.value = value;
    button.textContent = label;
    button.autofocus = value === 'cancel';
    return button;
  }));
  return waitForClose(prompt);
}

function display(name: string, dirty: boolean, state: SaveState) {
  if (lastName !== name) {
    lastName = name;
    if (!isMarkdown(name)) setPreview(false);
    else schedulePreview();
  }
  const label = element('state');
  const failure = state.protectionFailure || state.failure;
  label.toggleAttribute('data-failure', Boolean(failure));
  const saving = state.failure && dirty;
  label.textContent = state.protectionFailure ? 'Recovery copy could not be updated' : saving ? 'Not saved yet' :
    state.recovered ? 'Recovered draft · Unsaved' : dirty ? 'Unsaved changes' : name === 'Untitled' ? 'New document' : 'Saved';
  label.title = failure;
  retry.hidden = !saving;
  retry.disabled = controller.busy;
  const caption = `${name}${dirty ? '*' : ''} — NeightPlus${saving ? ' (Not saved yet)' : ''}`;
  if (titleText !== caption) {
    titleText = caption;
    void invoke('title', { caption }).catch(console.error);
  }
  scheduleStats();
  syncMenu();
}

const controller = new Controller({
  text: () => textarea.value,
  freeze(frozen) {
    if (frozen) {
      focusTarget = document.activeElement as HTMLElement;
      selection = {
        start: textarea.selectionStart, end: textarea.selectionEnd,
        direction: textarea.selectionDirection, scroll: textarea.scrollTop,
      };
    }
    textarea.readOnly = frozen;
    if (!frozen) {
      if (selection) {
        textarea.setSelectionRange(selection.start, selection.end, selection.direction);
        textarea.scrollTop = selection.scroll;
      }
      (selection && focusTarget?.isConnected && focusTarget !== document.body ? focusTarget : textarea).focus({ preventScroll: true });
    }
  },
  replace(text) {
    const fresh = textarea.cloneNode(false) as HTMLTextAreaElement;
    fresh.value = text;
    textarea.replaceWith(fresh);
    textarea = fresh;
    images = Object.create(null);
    selection = undefined;
    wireTextarea();
    if (!controller.busy) textarea.focus({ preventScroll: true });
    schedulePreview();
  },
  accepts(text) {
    const probe = document.createElement('textarea');
    probe.value = text;
    return probe.value === text;
  },
  display,
  guard: async () => {
    const choice = await ask('Save changes?', 'Save your changes before continuing?', [
      ['cancel', 'Cancel'], ['discard', 'Discard'], ['save', 'Save'],
    ]);
    return choice === 'discard' || choice === 'save' ? choice : 'cancel';
  },
  convert: async ({ legacy, mixed }) => await ask(
    legacy ? 'Convert File Encoding?' : 'Convert mixed line endings?',
    legacy ? `Saving these edits will convert ${legacy} to UTF-8.${mixed ? ' Mixed line endings will become LF.' : ''}`
      : 'This edited file has mixed line endings. Saving will use LF throughout.',
    [['cancel', 'Cancel'], ['convert', legacy ? 'Convert to UTF-8' : 'Convert to LF']],
  ) === 'convert',
  retrySaveAs: async error => await ask('Save did not complete', message(error), [
    ['cancel', 'Cancel'], ['saveAs', 'Save As…'],
  ]) === 'saveAs',
  error: async error => { await ask('Operation did not complete', message(error), [['cancel', 'OK']]); },
}, {
  pick: external => invoke<Document | null>('pick', { external }),
  activate: id => invoke('activate', { id }),
  save: (text, saveAs, convert, background, suggested) => invoke<Document | null>('save', { request: { text, saveAs, convert, background, suggested } }),
  finish: approved => invoke('finish', { approved }),
}, {
  checkpoint: draft => invoke('checkpoint', { draft }),
  clear: () => invoke('clear_recovery'),
});

function scheduleStats() {
  decorations.schedule();
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    const text = textarea.value;
    const selected = text.slice(textarea.selectionStart, textarea.selectionEnd);
    if (currentCounts?.text !== text) currentCounts = { text, values: counts(text), metrics: editorMetrics(text) };
    const total = currentCounts;
    const selection = selected ? { counts: counts(selected), metrics: editorMetrics(selected) } : null;
    const offset = textarea.selectionDirection === 'backward' ? textarea.selectionStart : textarea.selectionEnd;
    const caret = position(text, offset);
    const labels = {
      Words: `Words: ${selection ? `${selection.counts.wordCount} of ` : ''}${total.values.wordCount}`,
      Sentences: `Sentences: ${selection ? `${selection.metrics.sentences} of ` : ''}${total.metrics.sentences}`,
      Characters: `Chars: ${selection ? `${selection.counts.characterCount} of ` : ''}${total.values.characterCount}`,
      Line: `Ln ${caret.line}`, Column: `Col ${caret.column}`,
    };
    for (const name of STATUS_FIELDS) {
      const field = element(name.toLowerCase());
      field.textContent = labels[name];
      field.hidden = !settings.status[name];
    }
    const reading = element('reading');
    reading.hidden = !settings.reading;
    reading.textContent = `Read${selection ? ' (sel)' : ''}: ${readTime(selection?.metrics ?? total.metrics, settings)}`;
  }, 100);
}

function wireTextarea() {
  textarea.addEventListener('input', () => {
    if (composing) return;
    controller.refresh();
    schedulePreview();
  });
  for (const name of ['select', 'keyup', 'pointerup']) textarea.addEventListener(name, scheduleStats);
  textarea.addEventListener('scroll', () => {
    textarea.setAttribute('data-scrolling', '');
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => textarea.removeAttribute('data-scrolling'), 600);
    decorations.schedule();
  });
  textarea.addEventListener('contextmenu', contextMenu);
  let singleClick = 0;
  textarea.addEventListener('click', event => {
    if (event.detail === 1) singleClick = textarea.selectionStart;
    if (event.detail !== 3 || composing) return;
    const part = wordAt(textarea.value, singleClick);
    if (part?.isWordLike) {
      textarea.setSelectionRange(part.index, part.index + part.segment.length);
      void searchWord('google', part.segment).catch(notice);
    }
  });
  textarea.addEventListener('compositionstart', () => { composing = true; taps.reset(); });
  textarea.addEventListener('compositionend', () => {
    composing = false;
    controller.refresh();
    schedulePreview();
    setTimeout(flushDeferred, 0);
  });
}

function findStatus(text: string) {
  const result = element('find-result');
  result.textContent = text;
  result.hidden = !text;
}

function setReplace(visible: boolean) {
  element('replace-row').hidden = !visible;
  element('show-replace').setAttribute('aria-expanded', String(visible));
}

function showFind(replace: boolean) {
  if (findPanel.hidden) {
    const selected = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
    if (selected && !selected.includes('\n')) findInput.value = selected.replaceAll('\\', '\\\\');
  }
  findPanel.hidden = false;
  setReplace(replace);
  findStatus('');
  findInput.focus();
  findInput.select();
}

function hideFind() {
  findPanel.hidden = true;
  textarea.focus();
}

function selectRange(start: number, end = start) {
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);
  // Measure a hidden copy using the textarea’s width, wrapping, font and padding.
  // This also locates matches on wrapped lines in a long document.
  const mirror = document.createElement('div');
  const css = getComputedStyle(textarea);
  for (const property of ['font-family', 'font-size', 'line-height', 'font-weight', 'letter-spacing',
    'tab-size', 'padding-top', 'padding-left', 'padding-right']) {
    mirror.style.setProperty(property, css.getPropertyValue(property));
  }
  mirror.style.cssText += `position:absolute;visibility:hidden;inset:0 auto auto 0;width:${textarea.clientWidth}px;white-space:${settings.wrap ? 'pre-wrap' : 'pre'};overflow-wrap:${settings.wrap ? 'break-word' : 'normal'};`;
  mirror.append(textarea.value.slice(0, start));
  const marker = document.createElement('span');
  marker.textContent = textarea.value.slice(start, start + 2).replace(/\n/g, ' ') || '\u200b';
  mirror.append(marker);
  document.body.append(mirror);
  const top = marker.offsetTop;
  const height = parseFloat(css.lineHeight);
  if (top < textarea.scrollTop || top + height > textarea.scrollTop + textarea.clientHeight) {
    textarea.scrollTop = Math.max(0, top - textarea.clientHeight / 3);
  }
  if (!settings.wrap && (marker.offsetLeft < textarea.scrollLeft || marker.offsetLeft > textarea.scrollLeft + textarea.clientWidth - 25)) {
    textarea.scrollLeft = Math.max(0, marker.offsetLeft - 40);
  }
  mirror.remove();
  scheduleStats();
}

function find(reverse = false) {
  if (!findInput.value) { showFind(!element('replace-row').hidden); return; }
  const selection = { start: textarea.selectionStart, end: textarea.selectionEnd };
  const range = findLiteral(textarea.value, decodeEscapes(findInput.value), selection, reverse, matchCase.checked);
  if (!range) { findStatus('No matches'); if (findPanel.hidden) notice('No matches'); return; }
  findStatus('');
  selectRange(range.start, range.end);
}

function editText(text: string, start = textarea.selectionStart, end = textarea.selectionEnd) {
  if (textarea.readOnly || composing) return;
  // The textarea's native edit command keeps replacements in the WebView undo history.
  const current = textarea.value;
  const replacement = text.replace(/\r\n?/g, '\n');
  if (replacement === current.slice(start, end)) return;
  const scroll = textarea.scrollTop;
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);
  document.execCommand(replacement ? 'insertText' : 'delete', false, replacement);
  if (textarea.value === current) throw new Error('The WebView could not apply this edit.');
  textarea.scrollTop = scroll;
  controller.refresh();
  schedulePreview();
}

function replaceOne() {
  const current = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
  if (!matchesLiteral(current, decodeEscapes(findInput.value), matchCase.checked)) { find(); return; }
  editText(decodeEscapes(replaceInput.value));
  find();
}

function replaceAll() {
  const result = replaceLiteral(textarea.value, decodeEscapes(findInput.value), decodeEscapes(replaceInput.value), matchCase.checked);
  if (result.total) editText(result.text, 0, textarea.value.length);
  findStatus(result.total ? `Replaced ${result.total}` : 'No matches');
}

async function goTo() {
  const field = goToDialog.querySelector('input')!;
  field.max = String(textarea.value.split('\n').length);
  field.value = String(position(textarea.value, textarea.selectionStart).line);
  if (await waitForClose(goToDialog) !== 'go') return;
  const offset = offsetForLine(textarea.value, Number(field.value));
  if (offset !== null) selectRange(offset);
}

function activeWord() {
  return textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).trim()
    || wordAt(textarea.value, textarea.selectionStart)?.segment.trim() || '';
}

async function searchWord(service: 'google' | 'sorkuvai', word = activeWord()) {
  if (!word) { notice('Select a word or phrase to search.'); return; }
  const prefix = service === 'google' ? settings.googlePrefix : settings.sorkuvaiPrefix;
  await invoke('open_external', { url: prefix + encodeURIComponent(word) });
}

function contextMenu(event: MouseEvent) {
  if (composing) return;
  event.preventDefault();
  const chosen = activeWord();
  const items: [string, () => void][] = [];
  if (chosen) {
    const label = Array.from(chosen).slice(0, 45).join('');
    if (!/\s/.test(chosen)) items.push([`Search Sorkuvai for “${label}”`, () => { void searchWord('sorkuvai', chosen).catch(notice); }]);
    items.push([`Search Google for “${label}”`, () => { void searchWord('google', chosen).catch(notice); }]);
  }
  items.push(['Undo', () => { textarea.focus(); document.execCommand('undo'); }],
    ['Redo', () => { textarea.focus(); document.execCommand('redo'); }],
    ['Cut', () => { textarea.focus(); document.execCommand('cut'); }],
    ['Copy', () => { textarea.focus(); document.execCommand('copy'); }],
    ['Paste', () => dispatch('plainPaste')], ['Select All', () => textarea.select()]);
  popover('context-actions', event.clientX, event.clientY, items);
}

async function showEscapes() {
  const sequences: [string, string][] = [
    ['\\n', 'Newline'], ['\\t', 'Tab'], ['\\r', 'Carriage return'], ['\\f', 'Form feed'],
    ['\\v', 'Vertical tab'], ['\\0', 'NUL'], ['\\\\', 'Backslash'], ['\\x0A', 'Hex byte (example)'],
    ['\\u0B95', 'Unicode character க (example)'],
  ];
  const result = await options('Find/Replace Escape Sequences', [{
    name: 'escape', label: 'Insert', value: sequences[0][0],
    options: sequences.map(([code, label]) => [code, `${code}  ${label}`]),
  }], String.raw`Use two hex digits with \x and four with \u.`);
  if (result.choice === 'apply') {
    const field = priorFindFocus;
    field.setRangeText(String(result.values.escape), field.selectionStart ?? 0, field.selectionEnd ?? 0, 'end');
    field.focus();
  }
}

async function switchInput(slot?: number) {
  const keyboards = await invoke<Keyboards>('keyboard_layouts');
  const pair = layoutPair(keyboards.available, settings);
  if (!pair.length || (slot === undefined && pair.length < 2)) { notice('Add two input sources in your keyboard settings.'); return; }
  const target = pair[slot ?? (keyboards.current?.id === pair[0].id ? 1 : 0)];
  if (!target) { notice('That input source is unavailable.'); return; }
  await invoke<Layout | null>('switch_layout', { id: target.id });
  setTimeout(() => void refreshLayout(), 140);
}

async function applyMode(mode: 'writer' | 'techie') {
  const stored = await invoke<unknown>('mode_preset', { mode }).catch(() => null);
  const preset = stored ? settingsFrom(stored) : modeSettings(mode, mac);
  zoom = 0;
  persist(preset);
  if (!stored && mode === 'writer') {
    const keyboards = await invoke<Keyboards>('keyboard_layouts').catch(() => undefined);
    const tamil = keyboards?.available.find(layout => /anjal/i.test(layout.name + layout.id))
      ?? keyboards?.available.find(layout => /tamil/i.test(layout.name + layout.id));
    if (tamil) await invoke('switch_layout', { id: tamil.id }).catch(notice);
  }
  notice(mode === 'writer' ? 'Writer Mode' : 'Techie Mode');
}

type Diagnostics = {
  version: string; identifier: string; platform: string; architecture: string; osVersion?: string;
  profilePath: string; recoveryPath: string; documentPath: string | null; applicationPath: string | null; runtime: string | null;
  saveLogPath: string; saveActivity: { timeMs: number; outcome: string }[] | null;
};
async function showDebug() {
  const info = await invoke<Diagnostics>('debug_info');
  const keyboards = await invoke<Keyboards>('keyboard_layouts').catch(() => null);
  const report = [
    `NeightPlus ${info.version}`, `Application ID: ${info.identifier}`,
    `Platform: ${info.osVersion ?? info.platform} · ${info.architecture}`, `WebView: ${info.runtime ?? navigator.userAgent}`,
    `Keyboard: ${keyboards?.current?.name ?? 'System Default'}`,
    `Input sources: ${keyboards?.available.map(layout => layout.name).join(', ') || 'Unavailable'}`,
    `Font: ${settings.font} ${settings.size + zoom}px, weight ${settings.weight}`,
    `Word wrap: ${settings.wrap ? 'On' : 'Off'} · Margins: ${settings.margin}% · Line spacing: ${settings.spacing}`,
    `Appearance: ${settings.appearance} · Auto-save: ${settings.autosave || 'Off'}`,
    `Line numbers: ${settings.lineNumbers ? 'On' : 'Off'} · Word indices: ${settings.wordIndex ? 'On' : 'Off'} · Partial words: ${settings.partialWords ? 'On' : 'Off'}`,
    `Auto-hide scrollbar: ${settings.autoHideScrollbar ? 'On' : 'Off'} · Resume last file: ${settings.resume ? 'On' : 'Off'}`,
    `Status counters: ${STATUS_FIELDS.filter(name => settings.status[name]).join(', ') || 'None'}`,
    `Document: ${controller.dirty ? 'Unsaved changes' : 'Clean'} · ${counts(textarea.value).characterCount} characters`,
    `File encoding: ${controller.document?.legacy ?? 'UTF-8'}${controller.document?.mixed ? ' · mixed line endings' : ''}`,
    `Window: ${innerWidth} × ${innerHeight} · scale ${devicePixelRatio}`,
    `Display: ${screen.width} × ${screen.height} CSS pixels`,
  ].join('\n');
  element('debug-summary').textContent = report;
  const entries = [
    { key: 'app', label: 'App', path: info.applicationPath },
    { key: 'profile', label: 'Profile', path: info.profilePath },
    { key: 'recovery', label: 'Recovery', path: info.recoveryPath },
    { key: 'saveLog', label: 'Save Activity Log', path: info.saveLogPath },
    { key: 'document', label: 'Document', path: info.documentPath },
  ];
  const activity = info.saveActivity?.map(event => `${new Date(event.timeMs).toISOString()}  ${event.outcome}`).join('\n')
    || (info.saveActivity ? 'No save activity recorded.' : 'Save activity log unavailable.');
  element('debug-activity').textContent = activity;
  element('debug-paths').replaceChildren(...entries.map(({ key, label, path }) => {
    const row = document.createElement('div');
    const value = document.createElement('span');
    value.textContent = `${label}: ${path ?? 'Unavailable'}`;
    row.append(value);
    if (path) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy';
      copy.setAttribute('aria-label', `Copy ${label} path`);
      copy.onclick = () => { void invoke('copy_text', { text: path }).then(() => { copy.textContent = 'Copied'; }).catch(notice); };
      const show = document.createElement('button');
      show.type = 'button';
      show.textContent = 'Show';
      show.setAttribute('aria-label', `Show ${label} location`);
      show.onclick = () => { void invoke('show_debug_path', { target: key }).catch(notice); };
      row.append(copy, show);
    }
    return row;
  }));
  const dialog = element<HTMLDialogElement>('debug');
  const details = element<HTMLDetailsElement>('debug-path-section');
  details.open = false;
  element('copy-debug').onclick = () => {
    const paths = entries.map(({ label, path }) => `${label}: ${path ?? 'Unavailable'}`).join('\n');
    const diagnostic = `${report}\n\nRecent Save Activity\n${activity}`;
    const chosen = details.open ? `${diagnostic}\n\n${paths}` : diagnostic;
    void invoke('copy_text', { text: chosen }).then(() => { element('copy-debug').textContent = 'Copied'; }).catch(notice);
  };
  element('copy-debug').textContent = 'Copy Debug Info';
  element('default-markdown').textContent = mac ? 'Set Default Markdown App…' : 'Open Default Apps…';
  element('default-markdown').onclick = () => {
    dialog.close();
    void (async () => {
      if (!mac || await ask('Use NeightPlus for Markdown?', 'Your system may ask you to confirm the new default.', [
        ['cancel', 'Cancel'], ['change', 'Continue'],
      ]) === 'change') {
        await invoke('default_markdown');
        if (mac) notice('NeightPlus is now the default Markdown app.');
      }
    })().catch(notice);
  };
  if (await waitForClose(dialog) === 'reset' && await ask('Reset Configuration',
    'Restore the default editor preferences for this profile?', [['cancel', 'Cancel'], ['reset', 'Reset Preferences']]) === 'reset') {
    zoom = 0;
    persist({ ...DEFAULT_SETTINGS });
    notice('Editor preferences reset.');
  }
}

async function showAbout() {
  const dialog = element<HTMLDialogElement>('about');
  element<HTMLImageElement>('about-icon').src = appIcon;
  element('about-version').textContent = `Version ${version} · ${mac ? 'WebKit WKWebView' : 'Microsoft Edge WebView2 on Windows'}`;
  for (const link of dialog.querySelectorAll<HTMLButtonElement>('[data-project-link]')) {
    link.onclick = () => { void invoke('open_external', { url: projectUrl + link.dataset.projectLink }).catch(notice); };
  }
  await waitForClose(dialog);
}

async function insertReference(image: boolean) {
  const initial = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
  let address = '';
  let label = initial;
  let status = 'Enter an HTTP or HTTPS URL. Use Validate URL to check it.';
  while (true) {
    const result = await options(image ? 'Insert Image' : 'Insert Hyperlink', [
      { name: 'label', label: image ? 'Alternative text' : 'Link text', value: label },
      { name: 'address', label: 'URL', value: address, type: 'url' },
    ], status, [['validate', 'Validate URL']]);
    if (result.choice === 'cancel') return;
    address = String(result.values.address).trim();
    label = String(result.values.label);
    if (!externalLink(address) || (image && !/^https?:/i.test(address))) { status = 'Enter a supported URL.'; continue; }
    if (result.choice === 'validate') {
      try { status = `Validation returned HTTP ${await invoke<number>('probe_url', { url: address })}.`; }
      catch (error) { status = message(error); }
      continue;
    }
    const readable = (label || address).replace(/[\[\]]/g, '\\$&');
    editText(`${image ? '!' : ''}[${readable}](<${address.replace(/[<>\s]/g, encodeURIComponent)}>)`);
    return;
  }
}

function renderPreview() {
  if (preview.hidden) return;
  preview.innerHTML = markdownHtml(textarea.value, images);
}

function schedulePreview() {
  if (preview.hidden) return;
  if (textarea.value.length > 200_000) { preview.dataset.manual = 'true'; return; }
  delete preview.dataset.manual;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 160);
}

function setPreview(open: boolean) {
  preview.hidden = splitter.hidden = !open;
  if (open) renderPreview();
  else preview.replaceChildren();
  syncMenu();
}

function split(percentage: number) {
  const value = Math.max(25, Math.min(75, Math.round(percentage)));
  element('workspace').style.setProperty('--split', `${value}%`);
  splitter.setAttribute('aria-valuenow', String(value));
}

async function exportPdf() {
  const text = textarea.value;
  const documentName = controller.name;
  const title = documentName.replace(/\.(txt|md|markdown)$/i, '');
  const family = settings.font;
  const weight = settings.weight;
  const variants: [PdfVariant, number, boolean][] = [
    ['normal', weight, false], ['bold', Math.max(700, weight), false],
    ['italics', weight, true], ['bolditalics', Math.max(700, weight), true],
  ];
  const faces: Partial<Record<PdfVariant, InstalledPdfFace>> = {};
  if (family !== 'System') {
    await Promise.all(variants.map(async ([variant, weight, italic]) => {
      const face = await invoke<InstalledPdfFace | null>('pdf_font', { family, weight, italic }).catch(() => null);
      if (face) faces[variant] = face;
    }));
  }
  const { createPdf } = await import('./pdf');
  const { bytes, substituted } = await createPdf(text, isMarkdown(documentName), title, Math.max(10, settings.size + zoom), settings.spacing, images,
    family === 'System' ? undefined : { faces, italic: settings.italic });
  const path = await invoke<string | null>('export_pdf', { name: `${title}.pdf`, bytes: Array.from(bytes) });
  if (!path) return;
  const dialog = element<HTMLDialogElement>('exported-pdf');
  element<HTMLInputElement>('exported-pdf-path').value = path;
  element('exported-pdf-font-note').hidden = !substituted;
  const copy = element<HTMLButtonElement>('copy-pdf-path');
  copy.textContent = 'Copy Path';
  copy.onclick = () => {
    void invoke('copy_text', { text: path }).then(() => { copy.textContent = 'Copied'; }).catch(notice);
  };
  const action = await waitForClose(dialog);
  await invoke('finish_pdf_export', { open: action === 'open' });
}

async function recover(startup = false) {
  if (controller.dirty) {
    if (!startup) notice('Save the current document before recovering another draft.');
    return false;
  }
  const draft = await invoke<Draft | null>('recovery');
  if (!draft) { if (!startup) notice('No recovery copy is available.'); return false; }
  const untilChoice = (event: Event) => event.preventDefault();
  prompt.addEventListener('cancel', untilChoice);
  try {
    const choice = await ask('Recover unsaved writing?', `A recovery copy for “${draft.name}” was found. Open it as an unsaved draft?`, [
      ['discard', 'Discard Copy'], ['restore', 'Recover'],
    ]);
    if (choice === 'restore') { await controller.restoreDraft(draft); return true; }
    if (choice === 'discard') await invoke('clear_recovery');
    return false;
  } finally {
    prompt.removeEventListener('cancel', untilChoice);
  }
}

function isTerminal(action: string) { return action === 'close' || action === 'quit'; }

function flushDeferred() {
  if (booting || toolBusy || composing || !deferred) return;
  const action = deferred;
  deferred = undefined;
  dispatch(action);
}

function dispatch(action: string) {
  if (booting || toolBusy || composing) {
    if (isTerminal(action) || (!deferred && (fileActions.has(action) || action === 'osOpen'))) deferred = action;
    return;
  }
  if (fileActions.has(action) || action === 'osOpen') {
    void controller.run(action === 'osOpen' ? 'open' : action as Action, action === 'osOpen').catch(notice);
    return;
  }
  if (controller.busy) return;
  toolBusy = true;
  void command(action).catch(error => ask('Operation did not complete', message(error), [['cancel', 'OK']])).finally(() => {
    toolBusy = false;
    syncMenu();
    flushDeferred();
  });
}

async function command(action: string) {
  if (markdownActions.has(action)) {
    const edit = markdownEdit(textarea.value, textarea.selectionStart, textarea.selectionEnd, action);
    if (edit) {
      editText(edit.text, edit.start, edit.end);
      if (edit.selectStart !== undefined) textarea.setSelectionRange(edit.start + edit.selectStart, edit.start + (edit.selectEnd ?? edit.selectStart));
    }
    return;
  }
  if (action in spacingCodes) { persist({ ...settings, spacing: spacingCodes[action] }); return; }
  if (/^margin(0|5|10|15|20|25)$/.test(action)) { persist({ ...settings, margin: Number(action.slice(6)) }); return; }
  if (/^auto(0|2|5|15|30)$/.test(action)) { persist({ ...settings, autosave: Number(action.slice(4)) }); return; }
  const status = STATUS_FIELDS.find(name => action === 'status' + name);
  if (status) { persist({ ...settings, status: { ...settings.status, [status]: !settings.status[status] } }); return; }
  switch (action) {
    case 'find': showFind(false); break;
    case 'replace': case 'replaceAll': showFind(true); break;
    case 'findNext': find(); break;
    case 'findPrevious': find(true); break;
    case 'goTo': await goTo(); break;
    case 'escapes': await showEscapes(); break;
    case 'dateTime': editText(new Date().toLocaleString()); break;
    case 'plainPaste': {
      const contents = await invoke<string>('clipboard_text');
      if (contents) editText(contents);
      break;
    }
    case 'searchWeb': await searchWord('google'); break;
    case 'collapseLines': case 'insertLines': {
      const selected = textarea.selectionStart !== textarea.selectionEnd;
      const start = selected ? textarea.selectionStart : 0;
      const end = selected ? textarea.selectionEnd : textarea.value.length;
      editText(blankLines(textarea.value.slice(start, end), action === 'insertLines'), start, end);
      break;
    }
    case 'normalize': {
      const normalized = textarea.value.normalize('NFC');
      if (normalized === textarea.value) { notice('This document is already in NFC.'); break; }
      if (await ask('Normalize Unicode (NFC)?', 'This changes the Unicode sequences in the whole document. You can undo it.', [
        ['cancel', 'Cancel'], ['normalize', 'Normalize'],
      ]) === 'normalize') editText(normalized, 0, textarea.value.length);
      break;
    }
    case 'wrap': case 'lineNumbers': case 'wordIndex': case 'partialWords': case 'autoHideScrollbar': case 'resume':
      persist({ ...settings, [action]: !settings[action] }); break;
    case 'zoomIn': case 'zoomOut': case 'zoomReset':
      zoom = action === 'zoomReset' ? 0 : Math.max(6 - settings.size, Math.min(100 - settings.size, zoom + (action === 'zoomIn' ? 2 : -2)));
      applySettings();
      break;
    case 'preview':
      if (isMarkdown(controller.name)) setPreview(Boolean(preview.hidden));
      else { notice('Open or save a .md or .markdown file to enable preview.'); syncMenu(); }
      break;
    case 'refreshPreview': delete preview.dataset.manual; renderPreview(); break;
    case 'insertImage': await insertReference(true); break;
    case 'insertLink': await insertReference(false); break;
    case 'exportPdf': await exportPdf(); break;
    case 'newWindow': await invoke('new_window'); break;
    case 'recoveryFolder': await invoke('recovery_folder'); break;
    case 'recover': await recover(); break;
    case 'emptyRecovery': {
      if (await ask('Empty Recovery Folder?', 'Remove the recovery copies in this app’s storage? Copies belonging to other open windows are kept.', [
        ['cancel', 'Cancel'], ['empty', 'Empty Recovery Folder'],
      ]) === 'empty') {
        const cleared = await invoke<number>('empty_recovery');
        controller.resetCheckpoint();
        notice(`Removed ${cleared} recovery ${cleared === 1 ? 'copy' : 'copies'}.`);
      }
      break;
    }
    case 'writingFolder': await writingFolders(); break;
    case 'font': {
      const result = await fontSettings(settings);
      if (result !== settings) { zoom = 0; persist(result); }
      break;
    }
    case 'appearance': persist(await appearanceSettings(settings)); break;
    case 'readingTime': persist(await readingSettings(settings)); break;
    case 'language': persist(await languageSettings(settings, await invoke<Keyboards>('keyboard_layouts'))); break;
    case 'layout1': await switchInput(0); break;
    case 'layout2': await switchInput(1); break;
    case 'layoutToggle': await switchInput(); break;
    case 'saveWriter': case 'saveTechie':
      await invoke('mode_preset', { mode: action === 'saveWriter' ? 'writer' : 'techie', value: { ...settings, size: settings.size + zoom } });
      notice('Saved the current settings as a mode preset.');
      break;
    case 'writer': case 'techie': await applyMode(action); break;
    case 'debug': await showDebug(); break;
    case 'github': await invoke('open_external', { url: projectUrl }); break;
    case 'about': await showAbout(); break;
  }
}

for (const field of [findInput, replaceInput]) field.addEventListener('focus', () => { priorFindFocus = field; });
element('escapes').addEventListener('click', () => dispatch('escapes'));
element('words').addEventListener('click', event => { event.stopPropagation(); dispatch('wordIndex'); });
document.querySelector('footer')!.addEventListener('click', event => {
  if ((event.target as HTMLElement).closest('button')) return;
  const entries: [string, () => void][] = STATUS_FIELDS.map(name => [
    `${settings.status[name] ? '✓ ' : ''}${name === 'Line' || name === 'Column' ? 'Cursor ' + name : name.replace(/s$/, '') + ' Count'}`,
    () => dispatch('status' + name),
  ]);
  entries.splice(3, 0, ['Reading Time…', () => dispatch('readingTime')]);
  popover('status-actions', event.clientX, event.clientY, entries);
});
element('find-next').addEventListener('click', () => find());
element('find-previous').addEventListener('click', () => find(true));
element('close-find').addEventListener('click', hideFind);
element('show-replace').addEventListener('click', () => setReplace(Boolean(element('replace-row').hidden)));
element('replace-one').addEventListener('click', () => { try { replaceOne(); } catch (error) { notice(error); } });
element('replace-all').addEventListener('click', () => { try { replaceAll(); } catch (error) { notice(error); } });
findPanel.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') { event.preventDefault(); hideFind(); }
  if (event.key === 'Enter' && event.target === findInput) { event.preventDefault(); find(event.shiftKey); }
});
retry.addEventListener('click', () => dispatch('save'));
preview.addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-preview-image]');
  if (button?.dataset.previewImage !== undefined) {
    const address = button.dataset.previewImage;
    const loadedFor = images;
    button.disabled = true;
    void invoke<ImageData | null>('markdown_image', { address }).then(result => {
      if (result && loadedFor === images) { images[address] = result; renderPreview(); }
      else button.disabled = false;
    }).catch(error => { button.disabled = false; notice(error); });
    return;
  }
  const link = (event.target as Element).closest('a[href]') as HTMLAnchorElement | null;
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute('href')!;
  if (href.startsWith('#')) {
    try {
      const id = decodeURIComponent(href.slice(1));
      const target = document.getElementById(id) ?? document.getElementById(`md-${id}`);
      if (target && preview.contains(target)) target.scrollIntoView({ block: 'start' });
    } catch { /* A malformed fragment has no destination. */ }
  } else if (externalLink(href)) void invoke('open_external', { url: href }).catch(notice);
});
preview.addEventListener('auxclick', event => event.preventDefault());
splitter.addEventListener('pointerdown', event => splitter.setPointerCapture(event.pointerId));
splitter.addEventListener('pointermove', event => {
  if (!splitter.hasPointerCapture(event.pointerId)) return;
  const bounds = element('workspace').getBoundingClientRect();
  split((event.clientX - bounds.left) / bounds.width * 100);
});
splitter.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  split(Number(splitter.getAttribute('aria-valuenow')) + (event.key === 'ArrowRight' ? 5 : -5));
});
document.addEventListener('keydown', event => {
  const blocked = composing || event.isComposing || toolBusy || controller.busy || Boolean(document.querySelector('dialog[open]'));
  taps.down(event.code, performance.now(), !blocked && !event.altKey && !event.metaKey && !event.shiftKey, event.repeat);
  if (blocked) return;
  if (event.key === 'Escape' && !findPanel.hidden) hideFind();
  const editorShortcut = mac ? event.metaKey : event.ctrlKey;
  let command: string | undefined;
  if ((editorShortcut || event.ctrlKey) && !event.altKey && !event.shiftKey && (event.key === ',' || event.key === '.')) {
    command = event.key === ',' ? 'layout1' : 'layout2';
  } else if (event.key === 'F3' && event.shiftKey) command = 'findPrevious';
  else if ((editorShortcut && event.shiftKey && event.key.toLowerCase() === 'v') || (event.shiftKey && event.key === 'Insert')) command = 'plainPaste';
  else if (editorShortcut && ['+', '=', '-', '_', '0'].includes(event.key)) {
    command = event.key === '0' ? 'zoomReset' : ['-', '_'].includes(event.key) ? 'zoomOut' : 'zoomIn';
  }
  if (command) { event.preventDefault(); dispatch(command); }
});
document.addEventListener('keyup', event => {
  if (taps.up(event.code, performance.now()) && settings.quickSwitch && !composing && !controller.busy && !toolBusy) dispatch('layoutToggle');
});
window.addEventListener('blur', () => taps.reset());
document.addEventListener('pointerdown', () => taps.reset());
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => event.preventDefault());
let zoomMotion = 0;
let lastWheel = 0;
element('edit-surface').addEventListener('wheel', event => {
  if (composing || (!event.ctrlKey && !(mac && event.metaKey))) return;
  event.preventDefault();
  const now = performance.now();
  if (now - lastWheel > 250 || Math.sign(event.deltaY) !== Math.sign(zoomMotion)) zoomMotion = 0;
  lastWheel = now;
  zoomMotion += event.deltaY * (event.deltaMode === 0 ? 1 : 40);
  if (Math.abs(zoomMotion) >= 64) { dispatch(zoomMotion < 0 ? 'zoomIn' : 'zoomOut'); zoomMotion = 0; }
}, { passive: false });

let pinchScale = 1;
const surface = element('edit-surface');
surface.addEventListener('gesturestart', event => { event.preventDefault(); pinchScale = 1; });
surface.addEventListener('gesturechange', event => {
  event.preventDefault();
  const scale = (event as Event & { scale?: number }).scale ?? 1;
  if (composing || Math.abs(scale - pinchScale) < .12) return;
  dispatch(scale > pinchScale ? 'zoomIn' : 'zoomOut');
  pinchScale = scale;
});

async function refreshLayout() {
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
  try {
    const layout = await invoke<string | null>('input_layout');
    element('layout').textContent = layout ? `Keyboard: ${layout}` : '';
    element('layout').hidden = !layout;
  } catch { element('layout').hidden = true; }
}

async function start() {
  applySettings();
  wireTextarea();
  controller.refresh();
  textarea.focus();
  try {
    await listen<string>('editor-action', ({ payload }) => { nativeMenu = ''; dispatch(payload); });
    await listen<string>('editor-notice', ({ payload }) => notice(payload));
    await invoke('editor_ready');
    textarea.readOnly = true;
    if (!await recover(true) && settings.resume && deferred !== 'osOpen') {
      const last = await invoke<Document | null>('resume_document');
      if (last) await controller.resume(last);
    }
  } catch (error) {
    await ask('NeightPlus', message(error), [['cancel', 'OK']]);
  } finally {
    textarea.readOnly = false;
    booting = false;
    flushDeferred();
  }
  window.addEventListener('focus', refreshLayout);
  void refreshLayout();
  setInterval(refreshLayout, 1800);
  setInterval(() => {
    if (booting || controller.busy || composing) return;
    const autoSave = settings.autosave > 0 && (Date.now() >= nextAutoSave || controller.retryDue);
    if (autoSave) nextAutoSave = Date.now() + settings.autosave * 60_000;
    void controller.checkpoint(autoSave);
  }, 2200);
}

void start();
