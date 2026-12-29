import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankLines, ControlTaps, decodeEscapes, editorMetrics, layoutPair, markdownEdit, modeSettings, occurrences, visibleWords, wordAt } from './parity.ts';
import { DEFAULT_SETTINGS, settingsFrom } from './writing.ts';
import { markdownHtml } from './markdown.ts';

test('two brief modifier taps trigger layout toggle without interpreting shortcuts, repeats, or holds', () => {
  const taps = new ControlTaps();
  taps.down('ControlLeft', 100, true, false);
  assert.equal(taps.up('ControlLeft', 125), false);
  taps.down('ControlLeft', 280, true, false);
  taps.down('ControlLeft', 290, true, true);
  assert.equal(taps.up('ControlLeft', 310), true);
  taps.down('ControlLeft', 400, true, false);
  taps.down('KeyS', 415, true, false);
  assert.equal(taps.up('ControlLeft', 430), false);
  taps.down('ControlLeft', 500, true, false);
  assert.equal(taps.up('ControlLeft', 1000), false);
  taps.down('ControlLeft', 1100, false, false);
  assert.equal(taps.up('ControlLeft', 1120), false);
});

test('language selection prefers Tamil and English or the configured pair', () => {
  const layouts = [
    { id: 'com.apple.keylayout.Japanese', name: 'Japanese' },
    { id: 'com.apple.keylayout.ABC-India', name: 'ABC – India' },
    { id: 'com.apple.inputmethod.Tamil.AnjalIM', name: 'Tamil – Anjal' },
  ];
  assert.deepEqual(layoutPair(layouts, DEFAULT_SETTINGS), [layouts[1], layouts[2]]);
  assert.deepEqual(layoutPair(layouts, { ...DEFAULT_SETTINGS, forceBilingual: false, layoutOne: layouts[2].id, layoutTwo: layouts[0].id }), [layouts[2], layouts[0]]);
});

test('presets and metrics preserve Tamil type and configurable status', () => {
  const writer = modeSettings('writer', true);
  assert.equal(writer.font, 'Tamil MN');
  assert.deepEqual([writer.margin, writer.autosave, writer.reading, writer.status.Words], [25, 2, false, true]);
  const techie = modeSettings('techie', false);
  assert.deepEqual([techie.font, techie.lineNumbers, techie.partialWords, techie.resume], ['Nirmala UI', true, true, true]);
  assert.deepEqual(settingsFrom(writer), writer);
  assert.deepEqual(editorMetrics('தமிழ். English!'), { tamil: 1, english: 1, other: 0, sentences: 2, total: 2 });
  assert.deepEqual(editorMetrics('தமிழ். English!', { words: true, sentences: false, classify: false }),
    { tamil: 0, english: 0, other: 0, sentences: 0, total: 2 });
  assert.equal(wordAt('வணக்கம் there', 2)?.segment, 'வணக்கம்');
  assert.deepEqual(visibleWords('கி 😀 book'), [{ index: 0, length: 2 }, { index: 6, length: 4 }]);
  assert.deepEqual(occurrences('தமிழ் தமிழில் தமிழ்', 'தமிழ்'), [0, 14]);
});

test('literal escapes and blank-line actions preserve Unicode text', () => {
  assert.equal(decodeEscapes(String.raw`\u0B95\x0A\t\\`), 'க\n\t\\');
  assert.equal(blankLines('தமிழ்\nEnglish', true), 'தமிழ்\n\nEnglish\n\n');
  assert.equal(blankLines('தமிழ்\n\n\nEnglish', false), 'தமிழ்\n\nEnglish');
});

test('Markdown tools replace prior heading and emphasis markers and preserve the selected text', () => {
  const current = '## தமிழ்\nEnglish';
  assert.deepEqual(markdownEdit(current, 3, 8, 'h3'), { start: 0, end: 8, text: '### தமிழ்', selectStart: 0, selectEnd: 9 });
  assert.equal(markdownEdit('**தமிழ்**', 0, 9, 'emphasis')?.text, '*தமிழ்*');
  assert.equal(markdownEdit('தமிழ்', 0, 5, 'checkbox')?.text, '- [ ] தமிழ்');
  assert.equal(markdownEdit('\nText', 0, 0, 'h1')?.start, 0);
});

test('Markdown tasks and highlight stay local and image bytes render only after an explicit load', () => {
  const source = '- [x] **தமிழ்**\n\n==தமிழ்==\n\n![cover](cover.png)';
  const result = markdownHtml(source);
  assert.match(result, /<input type="checkbox" disabled checked/);
  assert.match(result, /<mark>தமிழ்<\/mark>/);
  assert.match(result, /data-preview-image="cover.png"/);
  assert.doesNotMatch(result, /<img/);
  assert.match(markdownHtml(source, { 'cover.png': { mime: 'image/png', encoded: 'AAAA' } }), /<img alt="cover" src="data:image\/png;base64,AAAA">/);
});
