export type Appearance = 'system' | 'light' | 'dark' | 'custom';
export const STATUS_FIELDS = ['Words', 'Sentences', 'Characters', 'Line', 'Column'] as const;
export type StatusField = typeof STATUS_FIELDS[number];
export type Settings = {
  font: string;
  size: number;
  margin: number;
  spacing: number;
  appearance: Appearance;
  wrap: boolean;
  autosave: number;
  resume: boolean;
  weight: number;
  italic: boolean;
  lineNumbers: boolean;
  wordIndex: boolean;
  autoHideScrollbar: boolean;
  partialWords: boolean;
  status: Record<StatusField, boolean>;
  reading: boolean;
  tamilSpeed: number;
  englishSpeed: number;
  quickSwitch: boolean;
  forceBilingual: boolean;
  layoutOne: string;
  layoutTwo: string;
  background: string;
  foreground: string;
  overlayColor: string;
  overlayText: number;
  overlayBackdropLight: number;
  overlayBackdropDark: number;
  overlayHaloLight: number;
  overlayHaloDark: number;
  overlayMargin: number;
  overlayAlign: 'left' | 'center' | 'right';
  overlayAdaptive: boolean;
  googlePrefix: string;
  sorkuvaiPrefix: string;
};

export const DEFAULT_SETTINGS: Settings = {
  font: 'System', size: 18, margin: 3, spacing: 1.5, appearance: 'system',
  wrap: true, autosave: 5, resume: false,
  weight: 400, italic: false, lineNumbers: false, wordIndex: false, autoHideScrollbar: false, partialWords: false,
  status: { Words: true, Sentences: true, Characters: true, Line: true, Column: true },
  reading: true, tamilSpeed: 150, englishSpeed: 250,
  quickSwitch: false, forceBilingual: true, layoutOne: '', layoutTwo: '',
  background: '#ffffff', foreground: '#242428',
  overlayColor: '#ffffff', overlayText: 82, overlayBackdropLight: 55, overlayBackdropDark: 55,
  overlayHaloLight: 20, overlayHaloDark: 46, overlayMargin: 20, overlayAlign: 'right', overlayAdaptive: true,
  googlePrefix: 'https://www.google.com/search?q=', sorkuvaiPrefix: 'https://sorkuvai.tn.gov.in/?q=',
};
export const SAVE_INTERVALS = [0, 2, 5, 15, 30];

export function externalAddress(value: string, protocols: readonly string[]): boolean {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function externalLink(href: string): boolean {
  return externalAddress(href, ['http:', 'https:', 'mailto:']);
}

export function isMarkdown(name: string): boolean {
  return /\.(md|markdown)$/i.test(name);
}

export function documentFilename(value: string, extension?: 'txt' | 'md'): string {
  const name = value.trim();
  const dot = name.lastIndexOf('.');
  const suffix = dot > 0 ? name.slice(dot + 1) : '';
  const stem = (dot > 0 ? name.slice(0, dot) : name).trimEnd().replace(/[. ]+$/, '');
  const filename = `${stem}.${extension ?? (/^(txt|md|markdown)$/i.test(suffix) ? suffix : 'txt')}`;
  if (!stem || /[\u0000-\u001f\u007f-\u009f<>:"/\\|?*]/.test(name)
      || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i.test(stem)
      || new TextEncoder().encode(filename).length > 255) {
    throw new Error('Enter a valid file name for a text or Markdown document.');
  }
  return filename;
}

export function settingsFrom(value: unknown): Settings {
  const data = (value && typeof value === 'object' ? value : {}) as Partial<Settings>;
  const number = (value: unknown, minimum: number, maximum: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum ? value : fallback;
  const color = (value: unknown, fallback: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const string = (value: unknown) => typeof value === 'string' && value.length <= 160 ? value : '';
  const boolean = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
  const url = (value: unknown, fallback: string) =>
    typeof value === 'string' && externalAddress(value, ['http:', 'https:']) ? value : fallback;
  return {
    font: typeof data.font === 'string' && data.font.trim() && data.font.length <= 100 ? data.font.trim() : DEFAULT_SETTINGS.font,
    size: number(data.size, 6, 100, DEFAULT_SETTINGS.size),
    margin: number(data.margin, 0, 25, DEFAULT_SETTINGS.margin),
    spacing: number(data.spacing, 1.2, 3, DEFAULT_SETTINGS.spacing),
    appearance: data.appearance === 'light' || data.appearance === 'dark' || data.appearance === 'custom' ? data.appearance : 'system',
    wrap: typeof data.wrap === 'boolean' ? data.wrap : DEFAULT_SETTINGS.wrap,
    autosave: SAVE_INTERVALS.includes(data.autosave ?? -1) ? data.autosave! : DEFAULT_SETTINGS.autosave,
    resume: data.resume === true,
    weight: number(data.weight, 100, 900, 400), italic: data.italic === true,
    lineNumbers: data.lineNumbers === true, wordIndex: data.wordIndex === true,
    autoHideScrollbar: data.autoHideScrollbar === true, partialWords: data.partialWords === true,
    status: Object.fromEntries(STATUS_FIELDS.map(name => [name, boolean(data.status?.[name], true)])) as Settings['status'],
    reading: boolean(data.reading, true),
    tamilSpeed: number(data.tamilSpeed, 50, 400, 150), englishSpeed: number(data.englishSpeed, 50, 400, 250),
    quickSwitch: data.quickSwitch === true, forceBilingual: boolean(data.forceBilingual, true),
    layoutOne: string(data.layoutOne), layoutTwo: string(data.layoutTwo),
    background: color(data.background, DEFAULT_SETTINGS.background), foreground: color(data.foreground, DEFAULT_SETTINGS.foreground),
    overlayColor: color(data.overlayColor, DEFAULT_SETTINGS.overlayColor),
    overlayText: number(data.overlayText, 0, 100, DEFAULT_SETTINGS.overlayText),
    overlayBackdropLight: number(data.overlayBackdropLight, 0, 100, DEFAULT_SETTINGS.overlayBackdropLight),
    overlayBackdropDark: number(data.overlayBackdropDark, 0, 100, DEFAULT_SETTINGS.overlayBackdropDark),
    overlayHaloLight: number(data.overlayHaloLight, 0, 100, DEFAULT_SETTINGS.overlayHaloLight),
    overlayHaloDark: number(data.overlayHaloDark, 0, 100, DEFAULT_SETTINGS.overlayHaloDark),
    overlayMargin: number(data.overlayMargin, 0, 60, DEFAULT_SETTINGS.overlayMargin),
    overlayAlign: data.overlayAlign === 'left' || data.overlayAlign === 'center' ? data.overlayAlign : 'right',
    overlayAdaptive: boolean(data.overlayAdaptive, true),
    googlePrefix: url(data.googlePrefix, DEFAULT_SETTINGS.googlePrefix),
    sorkuvaiPrefix: url(data.sorkuvaiPrefix, DEFAULT_SETTINGS.sorkuvaiPrefix),
  };
}

const words = new Intl.Segmenter('ta', { granularity: 'word' });
const characters = new Intl.Segmenter('ta', { granularity: 'grapheme' });

export function graphemeCount(text: string) {
  let count = 0;
  for (const _ of characters.segment(text)) count++;
  return count;
}

export function graphemeStarts(text: string) {
  const starts: number[] = [];
  for (const part of characters.segment(text)) starts.push(part.index);
  starts.push(text.length);
  return starts;
}

export function lineStarts(text: string) {
  const starts = [0];
  for (let index = text.indexOf('\n'); index >= 0; index = text.indexOf('\n', index + 1)) starts.push(index + 1);
  return starts;
}

export function counts(text: string) {
  let wordCount = 0;
  for (const word of words.segment(text)) if (word.isWordLike) wordCount++;
  return { wordCount, characterCount: graphemeCount(text) };
}

function locateLine(text: string, offset: number) {
  let line = 1;
  let start = 0;
  for (let index = text.indexOf('\n'); index >= 0 && index < offset; index = text.indexOf('\n', start)) {
    line++;
    start = index + 1;
  }
  return { line, start };
}

export function lineNumber(text: string, offset: number) {
  return locateLine(text, offset).line;
}

export function position(text: string, offset: number) {
  const { line, start } = locateLine(text, offset);
  return { line, column: graphemeCount(text.slice(start, offset)) + 1 };
}

export function offsetForLine(text: string, line: number): number | null {
  if (!Number.isSafeInteger(line) || line < 1) return null;
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return null;
    offset = next + 1;
  }
  return offset;
}

export type Range = { start: number; end: number };

function literal(query: string, matchCase: boolean) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, matchCase ? 'gu' : 'giu');
}

export function findLiteral(text: string, query: string, selection: Range, reverse: boolean, matchCase: boolean): Range | null {
  if (!query) return null;
  let first: Range | null = null;
  let last: Range | null = null;
  let before: Range | null = null;
  for (const match of text.matchAll(literal(query, matchCase))) {
    const range = { start: match.index, end: match.index + match[0].length };
    if (!reverse && range.start >= selection.end) return range;
    if (reverse && range.end > selection.start && before) return before;
    if (range.end <= selection.start) before = range;
    first ??= range;
    last = range;
  }
  return reverse ? before ?? last : first;
}

export function matchesLiteral(text: string, query: string, matchCase: boolean): boolean {
  if (!query) return false;
  const match = literal(query, matchCase).exec(text);
  return match?.index === 0 && match[0].length === text.length;
}

export function replaceLiteral(text: string, query: string, replacement: string, matchCase: boolean) {
  let total = 0;
  if (!query) return { text, total };
  const result = text.replace(literal(query, matchCase), () => { total++; return replacement; });
  return { text: result, total };
}
