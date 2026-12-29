import { occurrences, visibleWords } from './parity';
import { lineStarts, type Settings } from './writing';

const mirrorStyles = ['font-family', 'font-size', 'line-height', 'font-weight', 'font-style',
  'letter-spacing', 'tab-size', 'padding-top', 'padding-left', 'padding-right'];

export class Decorations {
  private readonly mirror = document.createElement('div');
  private readonly data = document.createTextNode('');
  private readonly getEditor: () => HTMLTextAreaElement;
  private readonly settings: () => Settings;
  private text?: string;
  private lines?: number[];
  private words?: ReturnType<typeof visibleWords>;
  private matches?: { query: string; indices: number[] };
  private frame = 0;
  private readonly resize: ResizeObserver;

  constructor(getEditor: () => HTMLTextAreaElement, settings: () => Settings) {
    this.getEditor = getEditor;
    this.settings = settings;
    this.mirror.className = 'text-mirror';
    this.mirror.setAttribute('aria-hidden', 'true');
    this.mirror.append(this.data);
    document.getElementById('edit-surface')!.append(this.mirror);
    this.resize = new ResizeObserver(() => this.schedule());
    this.resize.observe(document.getElementById('edit-surface')!);
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.render(); });
  }

  private render() {
    const editor = this.getEditor();
    const settings = this.settings();
    const gutter = document.getElementById('gutter')!;
    const layer = document.getElementById('adornments')!;
    const matches = document.getElementById('matches')!;
    gutter.hidden = !settings.lineNumbers;
    const value = editor.value;
    const selected = settings.partialWords && editor.selectionEnd - editor.selectionStart <= 200
      ? value.slice(editor.selectionStart, editor.selectionEnd) : '';
    const query = /\s/.test(selected) ? '' : selected;

    if (!settings.lineNumbers) this.lines = undefined;
    if (!settings.wordIndex) this.words = undefined;
    if (!query) this.matches = undefined;
    if (!settings.lineNumbers && !settings.wordIndex && !query) {
      this.text = undefined;
      if (this.data.length) this.data.data = '';
      gutter.replaceChildren();
      layer.replaceChildren();
      matches.hidden = true;
      return;
    }

    if (value !== this.text) {
      this.text = value;
      this.data.data = value + '\u200b';
      this.lines = undefined;
      this.words = undefined;
      this.matches = undefined;
    }
    const lines = settings.lineNumbers ? (this.lines ??= lineStarts(value)) : undefined;
    const words = settings.wordIndex ? (this.words ??= visibleWords(value)) : undefined;
    if (query && this.matches?.query !== query) this.matches = { query, indices: occurrences(value, query, 1001) };
    const hits = this.matches?.indices;
    if (lines) gutter.style.width = `${Math.max(34, 15 + String(lines.length).length * 8)}px`;

    const css = getComputedStyle(editor);
    for (const property of mirrorStyles) {
      const value = css.getPropertyValue(property);
      if (this.mirror.style.getPropertyValue(property) !== value) this.mirror.style.setProperty(property, value);
    }
    const width = editor.clientWidth;
    this.mirror.style.width = `${width}px`;
    this.mirror.style.whiteSpace = settings.wrap ? 'pre-wrap' : 'pre';
    this.mirror.style.overflowWrap = settings.wrap ? 'break-word' : 'normal';
    const origin = this.mirror.getBoundingClientRect();
    const scrollTop = editor.scrollTop;
    const scrollLeft = editor.scrollLeft;
    const lineHeight = parseFloat(css.lineHeight);
    const visible = editor.clientHeight;
    const range = document.createRange();
    const rect = (index: number) => {
      range.setStart(this.data, index);
      range.setEnd(this.data, Math.min(index + 1, this.data.length));
      return range.getBoundingClientRect();
    };
    const yOf = (index: number) => rect(index).top - origin.top - scrollTop;
    const firstVisible = (count: number, indexAt: (item: number) => number) => {
      let low = 0;
      let high = count;
      while (low < high) {
        const pivot = (low + high) >>> 1;
        if (yOf(indexAt(pivot)) < -lineHeight) low = pivot + 1;
        else high = pivot;
      }
      return low;
    };

    if (lines) {
      const numbers = document.createDocumentFragment();
      for (let i = firstVisible(lines.length, i => lines[i]); i < lines.length; i++) {
        const top = yOf(lines[i]);
        if (top > visible) break;
        const label = document.createElement('span');
        label.textContent = String(i + 1);
        label.style.top = `${top}px`;
        numbers.append(label);
      }
      gutter.replaceChildren(numbers);
    } else if (gutter.childNodes.length) {
      gutter.replaceChildren();
    }

    const content = document.createDocumentFragment();
    matches.hidden = !hits?.length;
    if (hits?.length) {
      const label = `Matches: ${hits.length > 1000 ? '1000+' : hits.length}`;
      if (matches.textContent !== label) matches.textContent = label;
      const count = Math.min(hits.length, 1000);
      for (let i = firstVisible(count, i => hits[i] + query.length - 1); i < count; i++) {
        const index = hits[i];
        if (yOf(index) > visible) break;
        range.setStart(this.data, index);
        range.setEnd(this.data, index + query.length);
        for (const box of range.getClientRects()) {
          const left = box.left - origin.left - scrollLeft;
          const top = box.top - origin.top - scrollTop;
          if (left > width || left + box.width < 0 || top > visible || top + box.height < 0) continue;
          const marker = document.createElement('span');
          marker.className = 'substring-marker';
          marker.style.cssText = `left:${left}px;top:${top}px;width:${box.width}px;height:${box.height}px`;
          content.append(marker);
        }
      }
    }
    if (words?.length) {
      const dark = document.documentElement.dataset.appearance === 'dark' ||
        (document.documentElement.dataset.appearance === 'system' && matchMedia('(prefers-color-scheme:dark)').matches);
      const backdrop = (dark ? settings.overlayBackdropDark : settings.overlayBackdropLight) / 100;
      const halo = (dark ? settings.overlayHaloDark : settings.overlayHaloLight) / 100;
      const density = settings.overlayAdaptive && parseFloat(css.fontSize) < 15 ? 2 : 1;
      const first = firstVisible(words.length, i => words[i].index);
      for (let i = Math.ceil(first / density) * density; i < words.length; i += density) {
        const word = words[i];
        const box = rect(word.index);
        const top = box.top - origin.top - scrollTop;
        if (top > visible) break;
        const left = box.left - origin.left - scrollLeft;
        let x = left;
        if (settings.overlayAlign !== 'left') {
          const right = rect(word.index + word.length - 1).right - origin.left - scrollLeft;
          x = settings.overlayAlign === 'center' ? (left + right) / 2 : right;
        }
        if (x < 0 || x > width) continue;
        const label = document.createElement('span');
        label.className = 'word-index';
        label.textContent = String(i + 1);
        label.style.left = `${x}px`;
        label.style.top = `${top + (settings.overlayMargin - 20) / 2}px`;
        label.style.color = settings.overlayColor;
        label.style.opacity = String(settings.overlayText / 100);
        label.style.background = `rgb(12 24 38 / ${backdrop})`;
        label.style.textShadow = `0 0 4px rgb(0 0 0 / ${halo})`;
        label.style.transform = settings.overlayAlign === 'left' ? 'none' : settings.overlayAlign === 'right' ? 'translateX(-100%)' : 'translateX(-50%)';
        content.append(label);
      }
    }
    layer.replaceChildren(content);
  }
}
