import { invoke } from '@tauri-apps/api/core';
import { options, type Field } from './options';
import { DEFAULT_SETTINGS, settingsFrom, type Settings } from './writing';
import { type Layout } from './parity';

const lookup = [
  ['system', 'Follow OS'], ['dark', 'Dark'], ['light', 'Light'], ['custom', 'Custom Colors'],
] as [string, string][];

function applyValues(settings: Settings, fields: Field[], values: Record<string, string | boolean>) {
  return settingsFrom({
    ...settings,
    ...Object.fromEntries(fields.map(field => [field.name, field.type === 'number' || typeof field.value === 'number'
      ? Number(values[field.name]) : values[field.name]])),
  });
}

export async function fontSettings(settings: Settings) {
  const installed = await invoke<string[]>('fonts').catch(() => []);
  const families = [...new Set(installed.map(name => name.trim()).filter(name => name && name !== 'System'))];
  families.sort((a, b) => a.localeCompare(b));
  const faces: [string, string][] = [['System', 'System Default'], ...families.map(name => [name, name] as [string, string])];
  if (!faces.some(([value]) => value === settings.font)) {
    faces.splice(1, 0, [settings.font, `${settings.font} (current setting)`]);
  }
  const fields: Field[] = [
    { name: 'font', label: 'Font face', value: settings.font, options: faces, searchLabel: 'Search fonts' },
    { name: 'size', label: 'Size (px)', value: settings.size, type: 'number', min: 6, max: 100 },
    { name: 'weight', label: 'Weight', value: settings.weight, options: [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['900', 'Black']] },
    { name: 'italic', label: 'Italic', value: settings.italic, type: 'checkbox' },
  ];
  const description = families.length ? `${families.length} installed font families.` : 'The installed font list is unavailable. You can still use the current face or the system default.';
  const result = await options('Font', fields, description);
  return result.choice === 'apply' ? applyValues(settings, fields, result.values) : settings;
}

export async function readingSettings(settings: Settings) {
  const fields: Field[] = [
    { name: 'reading', label: 'Show Reading Time', value: settings.reading, type: 'checkbox' },
    { name: 'tamilSpeed', label: 'Tamil words per minute', value: settings.tamilSpeed, type: 'number', min: 50, max: 400, step: 50 },
    { name: 'englishSpeed', label: 'English words per minute', value: settings.englishSpeed, type: 'number', min: 50, max: 400, step: 50 },
  ];
  const result = await options('Reading Time', fields, 'Other scripts use 180 words per minute. Counts follow the selection when text is selected.');
  return result.choice === 'apply' ? applyValues(settings, fields, result.values) : settings;
}

export async function appearanceSettings(settings: Settings) {
  const pct = (name: string, label: string, value: number): Field => ({ name, label, value, type: 'number', min: 0, max: 100 });
  const fields: Field[] = [
    { name: 'appearance', label: 'Theme', value: settings.appearance, options: lookup },
    { name: 'background', label: 'Custom background', value: settings.background, type: 'color' },
    { name: 'foreground', label: 'Custom text', value: settings.foreground, type: 'color' },
    { name: 'overlayColor', label: 'Index number color', value: settings.overlayColor, type: 'color' },
    pct('overlayText', 'Index number opacity (%)', settings.overlayText),
    pct('overlayBackdropLight', 'Index backdrop, light (%)', settings.overlayBackdropLight),
    pct('overlayBackdropDark', 'Index backdrop, dark (%)', settings.overlayBackdropDark),
    pct('overlayHaloLight', 'Index halo, light (%)', settings.overlayHaloLight),
    pct('overlayHaloDark', 'Index halo, dark (%)', settings.overlayHaloDark),
    { ...pct('overlayMargin', 'Index top offset', settings.overlayMargin), max: 60 },
    { name: 'overlayAlign', label: 'Index alignment', value: settings.overlayAlign, options: ['left', 'center', 'right'] },
    { name: 'overlayAdaptive', label: 'Adapt index density', value: settings.overlayAdaptive, type: 'checkbox' },
    { name: 'googlePrefix', label: 'Google search URL', value: settings.googlePrefix, type: 'url' },
    { name: 'sorkuvaiPrefix', label: 'Sorkuvai search URL', value: settings.sorkuvaiPrefix, type: 'url' },
  ];
  let draft = settings;
  for (;;) {
    const controls = fields.map(field => ({ ...field, value: draft[field.name as keyof Settings] as Field['value'] }));
    const result = await options('Appearance', controls, 'Theme and Word Index Overlay settings.', [
      ['reset-theme', 'Reset Theme'], ['reset-index', 'Reset Word Index'],
    ]);
    if (result.choice === 'cancel') return settings;
    draft = applyValues(draft, fields, result.values);
    if (result.choice === 'apply') return draft;
    const group = result.choice === 'reset-theme'
      ? ['appearance', 'background', 'foreground'] : fields.filter(field => field.name.startsWith('overlay')).map(field => field.name);
    draft = settingsFrom({ ...draft, ...Object.fromEntries(group.map(key => [key, DEFAULT_SETTINGS[key as keyof Settings]])) });
  }
}

export type Keyboards = { available: Layout[]; current: Layout | null };
export async function languageSettings(settings: Settings, keyboards: Keyboards) {
  const layouts = keyboards.available.map(layout => [layout.id, layout.name] as [string, string]);
  const fields: Field[] = [
    { name: 'quickSwitch', label: 'Enable double-Control language switch', value: settings.quickSwitch, type: 'checkbox' },
    { name: 'forceBilingual', label: 'Prefer the detected Tamil and English pair', value: settings.forceBilingual, type: 'checkbox' },
    { name: 'layoutOne', label: 'Layout 1', value: settings.layoutOne, options: [['', 'First available'], ...layouts] },
    { name: 'layoutTwo', label: 'Layout 2', value: settings.layoutTwo, options: [['', 'Second available'], ...layouts] },
  ];
  const explanation = layouts.length >= 2
    ? 'Tap Control twice to switch. Control+, and Control+. select layout 1 and layout 2. Turn off the preferred pair to use your chosen layouts.'
    : 'Add two input sources in your system keyboard settings to switch between them here.';
  const result = await options('Language Switch', fields, explanation);
  return result.choice === 'apply' ? applyValues(settings, fields, result.values) : settings;
}

export async function writingFolders() {
  type Folder = { name: string; available: boolean };
  let list = await invoke<Folder[]>('writing_folders');
  while (true) {
    const field: Field = {
      name: 'folder', label: 'Writing folder', value: list.length ? '0' : '',
      options: list.length ? list.map((folder, index) => [String(index), folder.name + (folder.available ? '' : ' (access expired)')]) : [['', 'No folders selected']],
    };
    const result = await options('Writing Folders', [field],
      'Choose folders to allow safe saves and retained access after restart.',
      list.length ? [['add', 'Add Folder…'], ['remove', 'Remove']] : [['add', 'Add Folder…']]);
    if (result.choice === 'add') list = await invoke('writing_folders', { change: 'add' });
    else if (result.choice === 'remove') list = await invoke('writing_folders', { change: 'remove', index: Number(result.values.folder) });
    else return;
  }
}
