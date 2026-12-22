import { occurrences, visibleWords } from './parity';
import type { Settings } from './writing';

const mirrorStyles = ['font-family', 'font-size', 'line-height', 'font-weight', 'font-style',
  'letter-spacing', 'tab-size', 'padding-top', 'padding-left', 'padding-right'];

export class Decorations {
  private readonly mirror = document.createElement('div');
  private readonly data = document.createTextNode('');
  private text = '';
  private lines = [0];
  private words: ReturnType<typeof visibleWords> = [];
  private frame = 0;
  private resize: ResizeObserver;

  constructor(private getEditor: () => HTMLTextAreaElement, private settings: () => Settings) {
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
    const selected = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    const query = settings.partialWords && selected.length <= 200 && !/\s/.test(selected) ? selected : '';
    if (!settings.lineNumbers && !settings.wordIndex && !query) {
      gutter.replaceChildren();
      layer.replaceChildren();
      matches.hidden = true;
      return;
    }

    const value = editor.value;
    const sourceChanged = value !== this.text;
    if (sourceChanged) {
      this.text = value;
      this.data.data = value + '\u200b';
      this.lines = [0];
      for (let index = value.indexOf('\n'); index >= 0; index = value.indexOf('\n', index + 1)) this.lines.push(index + 1);
      this.words = [];
    }
    if (!this.data.length) this.data.data = '\u200b';
    if (settings.wordIndex && !this.words.length && value) this.words = visibleWords(value);
    const css = getComputedStyle(editor);
    for (const property of mirrorStyles) this.mirror.style.setProperty(property, css.getPropertyValue(property));
    this.mirror.style.width = `${editor.clientWidth}px`;
    this.mirror.style.whiteSpace = settings.wrap ? 'pre-wrap' : 'pre';
    this.mirror.style.overflowWrap = settings.wrap ? 'break-word' : 'normal';
    const origin = this.mirror.getBoundingClientRect();
    const scrollTop = editor.scrollTop;
    const scrollLeft = editor.scrollLeft;
    const lineHeight = parseFloat(css.lineHeight);
    const visible = editor.clientHeight;
    const rect = (index: number) => {
      const range = document.createRange();
      range.setStart(this.data, index);
      range.setEnd(this.data, Math.min(index + 1, this.data.length));
      return range.getBoundingClientRect();
    };
    const yOf = (index: number) => rect(index).top - origin.top - scrollTop;
    const firstVisible = (indices: number[]) => {
      let low = 0;
      let high = indices.length;
      while (low < high) {
        const pivot = (low + high) >>> 1;
        if (yOf(indices[pivot]) < -lineHeight) low = pivot + 1;
        else high = pivot;
      }
      return low;
    };

    if (settings.lineNumbers) {
      gutter.style.width = `${Math.max(34, 15 + String(this.lines.length).length * 8)}px`;
      const numbers = document.createDocumentFragment();
      for (let i = firstVisible(this.lines); i < this.lines.length; i++) {
        const top = yOf(this.lines[i]);
        if (top > visible) break;
        const label = document.createElement('span');
        label.textContent = String(i + 1);
        label.style.top = `${top}px`;
        numbers.append(label);
      }
      gutter.replaceChildren(numbers);
    }

    const content = document.createDocumentFragment();
    const hits = occurrences(value, query, 1001);
    matches.hidden = !hits.length;
    matches.textContent = `Matches: ${hits.length > 1000 ? '1000+' : hits.length}`;
    for (const index of hits.slice(0, 1000)) {
      const top = yOf(index);
      if (top < -lineHeight || top > visible) continue;
      const range = document.createRange();
      range.setStart(this.data, index);
      range.setEnd(this.data, index + query.length);
      for (const box of range.getClientRects()) {
        const marker = document.createElement('span');
        marker.className = 'substring-marker';
        marker.style.cssText = `left:${box.left - origin.left - scrollLeft}px;top:${box.top - origin.top - scrollTop}px;width:${box.width}px;height:${box.height}px`;
        content.append(marker);
      }
    }
    if (settings.wordIndex) {
      const starts = this.words.map(word => word.index);
      const dark = document.documentElement.dataset.appearance === 'dark' ||
        (document.documentElement.dataset.appearance === 'system' && matchMedia('(prefers-color-scheme:dark)').matches);
      const backdrop = (dark ? settings.overlayBackdropDark : settings.overlayBackdropLight) / 100;
      const halo = (dark ? settings.overlayHaloDark : settings.overlayHaloLight) / 100;
      const density = settings.overlayAdaptive && parseFloat(css.fontSize) < 15 ? 2 : 1;
      for (let i = firstVisible(starts); i < starts.length; i++) {
        const box = rect(starts[i]);
        const top = box.top - origin.top - scrollTop;
        if (top > visible) break;
        if (i % density) continue;
        const word = this.words[i];
        const end = rect(word.index + word.segment.length - 1);
        const left = box.left - origin.left - scrollLeft;
        const right = end.right - origin.left - scrollLeft;
        const x = settings.overlayAlign === 'left' ? left : settings.overlayAlign === 'center' ? (left + right) / 2 : right;
        if (x < 0 || x > editor.clientWidth) continue;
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
