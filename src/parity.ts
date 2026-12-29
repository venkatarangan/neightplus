import { DEFAULT_SETTINGS, type Settings } from './writing.ts';

const wordBreaks = new Intl.Segmenter('ta', { granularity: 'word' });
const sentenceBreaks = new Intl.Segmenter('ta', { granularity: 'sentence' });

export function editorMetrics(text: string, fields: { words: boolean; sentences: boolean; classify?: boolean } = { words: true, sentences: true }) {
  let tamil = 0;
  let english = 0;
  let other = 0;
  let sentences = 0;
  let total = 0;
  if (fields.words) {
    for (const token of wordBreaks.segment(text)) {
      if (!token.isWordLike) continue;
      total++;
      if (fields.classify === false) continue;
      if (/\p{Script=Tamil}/u.test(token.segment)) tamil++;
      else if (/\p{Script=Latin}/u.test(token.segment)) english++;
      else other++;
    }
  }
  if (fields.sentences) {
    for (const token of sentenceBreaks.segment(text)) if (/[\p{L}\p{N}]/u.test(token.segment)) sentences++;
  }
  return { tamil, english, other, sentences, total };
}

export function readTime(metrics: ReturnType<typeof editorMetrics>, settings: Pick<Settings, 'tamilSpeed' | 'englishSpeed'>) {
  const minutes = metrics.tamil / settings.tamilSpeed + metrics.english / settings.englishSpeed + metrics.other / 180;
  const duration = minutes < 1 ? '<1 min' : `${Math.ceil(minutes)} min`;
  if (!metrics.total) return duration;
  const tamil = Math.round(metrics.tamil * 100 / metrics.total);
  const english = Math.round(metrics.english * 100 / metrics.total);
  return `${duration} · TA ${tamil}% EN ${english}%`;
}

export function modeSettings(mode: 'writer' | 'techie', mac: boolean): Settings {
  return mode === 'writer' ? {
    ...DEFAULT_SETTINGS, font: mac ? 'Tamil MN' : 'Nirmala UI', size: 32,
    spacing: 2, margin: 25, autosave: 2, autoHideScrollbar: true, reading: false,
    status: { Words: true, Sentences: false, Characters: false, Line: false, Column: false },
  } : {
    ...DEFAULT_SETTINGS, font: mac ? 'Tamil Sangam MN' : 'Nirmala UI', size: 19,
    margin: 0, autosave: 2, lineNumbers: true, partialWords: true, resume: true,
  };
}

export function decodeEscapes(text: string) {
  const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\n', f: '\f', v: '\v', '0': '\0', '\\': '\\' };
  return text.replace(/\\(x[0-9a-f]{2}|u[0-9a-f]{4}|[ntrfv0\\])/gi, (match, token: string) => {
    if (/^[xu]/i.test(token)) {
      const unit = Number.parseInt(token.slice(1), 16);
      return unit === 13 ? '\n' : String.fromCharCode(unit);
    }
    return escapes[token.toLowerCase()] ?? match;
  });
}

export function blankLines(text: string, insert: boolean) {
  if (!insert) return text.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');
  return text.replace(/^(.*\S.*)(\n|$)/gm, (_, line: string, ending: string) => `${line}${ending || '\n'}\n`);
}

export function wordAt(text: string, offset: number) {
  const segments = wordBreaks.segment(text);
  const current = segments.containing(offset);
  if (current?.isWordLike) return current;
  const previous = segments.containing(offset - 1);
  return previous?.isWordLike ? previous : current;
}

export function visibleWords(text: string) {
  const words: { index: number; length: number }[] = [];
  for (const part of wordBreaks.segment(text)) {
    if (part.isWordLike) words.push({ index: part.index, length: part.segment.length });
  }
  return words;
}

export function occurrences(text: string, query: string, maximum = 1000) {
  const matches: number[] = [];
  if (!query.trim()) return matches;
  for (let index = text.indexOf(query); index >= 0 && matches.length < maximum; index = text.indexOf(query, index + query.length)) {
    matches.push(index);
  }
  return matches;
}

export type Layout = { id: string; name: string };
export function layoutPair(list: Layout[], settings: Settings): Layout[] {
  const first = list.find(layout => layout.id === settings.layoutOne);
  const second = list.find(layout => layout.id === settings.layoutTwo);
  if (!settings.forceBilingual) {
    const start = first ?? list[0];
    const end = second && second.id !== start?.id ? second : list.find(layout => layout.id !== start?.id);
    return [start, end].filter((value): value is Layout => Boolean(value));
  }
  const tamil = list.find(layout => /anjal/i.test(layout.name + layout.id))
    ?? list.find(layout => /tamil/i.test(layout.name + layout.id));
  const english = list.find(layout => /english|\babc\b|\.US$|\.British$|\.Australian$/i.test(layout.name + ' ' + layout.id));
  if (english && tamil && english.id !== tamil.id) return [english, tamil];
  return list.slice(0, 2);
}

export class ControlTaps {
  private downAt = -Infinity;
  private lastTap = -Infinity;
  private code = '';
  reset() { this.downAt = this.lastTap = -Infinity; this.code = ''; }
  down(code: string, now: number, alone: boolean, repeat: boolean) {
    if (repeat && code === this.code) return;
    if (!alone || !/^Control(Left|Right)$/.test(code)) { this.reset(); return; }
    if (this.code && this.code !== code) { this.reset(); return; }
    this.downAt = now;
    this.code = code;
  }
  up(code: string, now: number) {
    if (code !== this.code || now - this.downAt > 280) { this.reset(); return false; }
    this.code = '';
    const twice = now - this.lastTap <= 400;
    this.lastTap = twice ? -Infinity : now;
    return twice;
  }
}

type Write = { start: number; end: number; text: string; selectStart?: number; selectEnd?: number };
export function markdownEdit(value: string, start: number, end: number, action: string): Write | null {
  const selection = value.slice(start, end);
  const inline: Record<string, string> = { emphasis: '*', strong: '**', strongEmphasis: '***', highlight: '==', strike: '~~' };
  if (action in inline) {
    const marker = inline[action];
    if (value.slice(start - marker.length, start) === marker && value.slice(end, end + marker.length) === marker) {
      return { start: start - marker.length, end: end + marker.length, text: selection, selectStart: 0, selectEnd: selection.length };
    }
    const marked = selection.match(/^(\*{1,3}|_{1,3}|~~|==)([\s\S]+?)\1$/);
    const plain = marked?.[2] ?? selection;
    if (marked?.[1] === marker) return { start, end, text: plain, selectStart: 0, selectEnd: plain.length };
    return { start, end, text: marker + plain + marker, selectStart: marker.length, selectEnd: marker.length + plain.length };
  }
  if (action === 'rule') return { start, end, text: '\n\n---\n\n' };
  if (action === 'table') return { start, end, text: '\n\n| Heading 1 | Heading 2 |\n| --- | --- |\n| ' + (selection || 'Cell 1') + ' | Cell 2 |\n\n' };
  if (action === 'codeBlock') {
    const plain = selection.replace(/^\x60{3}[^\n]*\n([\s\S]*?)\n\x60{3}$/, '$1');
    const fence = '\x60'.repeat(Math.max(3, ...Array.from(plain.matchAll(/\x60+/g), match => match[0].length + 1)));
    return { start, end, text: `${fence}\n${plain}\n${fence}`, selectStart: fence.length + 1, selectEnd: fence.length + 1 + plain.length };
  }
  const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const nextBreak = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  const lineEnd = nextBreak < 0 ? value.length : nextBreak;
  if (!/^h[1-6]$/.test(action) && !['unordered', 'ordered', 'checkbox', 'quote'].includes(action)) return null;
  const text = value.slice(lineStart, lineEnd).split('\n').map((line, index) => {
    if (!line.trim() && index > 0) return line;
    if (/^h[1-6]$/.test(action)) return '#'.repeat(Number(action[1])) + ' ' + line.replace(/^\s*#{1,6}\s+/, '');
    if (action === 'quote') return '> ' + line.replace(/^>\s?/, '');
    const clean = line.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '');
    if (action === 'ordered') return `${index + 1}. ${clean}`;
    return (action === 'checkbox' ? '- [ ] ' : '- ') + clean;
  }).join('\n');
  return { start: lineStart, end: lineEnd, text, selectStart: selection ? 0 : text.length, selectEnd: text.length };
}
