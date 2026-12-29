import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditorStatistics, type StatisticsLabels } from './statistics.ts';
import { DEFAULT_SETTINGS, position } from './writing.ts';

test('statistics count a Tamil selection and use the active end of a backward selection', async () => {
  const editor = new EditorStatistics();
  const text = 'தமிழ். English!\nகி😀';
  assert.deepEqual(await editor.labels(text, 0, 5, 'backward', DEFAULT_SETTINGS), {
    Words: '1 of 3 words', Sentences: '1 of 3 sentences', Characters: '3 of 16 characters',
    Line: 'Ln 1', Column: 'Col 1', Reading: '<1 min · TA 100% EN 0% (selection)',
  });
});

test('statistics enable fields individually and invalidate totals when text changes', async () => {
  const editor = new EditorStatistics();
  const status = { Words: false, Sentences: false, Characters: false, Line: false, Column: false };
  const empty = { ...DEFAULT_SETTINGS, reading: false, status };
  const words = { ...empty, status: { ...status, Words: true } };
  const sentences = { ...empty, status: { ...status, Words: true, Sentences: true } };
  assert.deepEqual(await editor.labels('தமிழ்', 0, 0, 'none', empty), {});
  assert.deepEqual(await editor.labels('தமிழ்', 0, 0, 'none', words), { Words: '1 word' });
  assert.deepEqual(await editor.labels('தமிழ்', 1, 1, 'none', sentences), { Words: '1 word', Sentences: '1 sentence' });
  assert.deepEqual(await editor.labels('', 0, 0, 'none', words), { Words: '0 words' });
  assert.deepEqual(await editor.labels('தமிழ் English', 0, 5, 'forward', { ...empty, reading: true }), {
    Reading: '<1 min · TA 100% EN 0% (selection)',
  });
});

test('cached columns preserve caret offsets inside multi-unit graphemes and after newlines', async () => {
  const editor = new EditorStatistics();
  const text = '👩‍👩\nகி🇮🇳\n';
  for (let offset = 0; offset <= text.length; offset++) {
    const { line, column } = position(text, offset);
    const labels = await editor.labels(text, offset, offset, 'none', DEFAULT_SETTINGS);
    assert.equal(labels?.Line, `Ln ${line}`);
    assert.equal(labels?.Column, `Col ${column}`);
  }
  const longLine = 'கி'.repeat(50_001);
  assert.equal((await editor.labels(longLine, 51, 51, 'none', DEFAULT_SETTINGS))?.Column, 'Col 27');
});

test('large document requests coalesce and caret moves reuse the worker document', async () => {
  const messages: { text?: string; caret: number }[] = [];
  const worker = {
    onmessage: undefined as ((message: { data: StatisticsLabels }) => void) | undefined,
    postMessage: (request: (typeof messages)[number]) => { messages.push(request); },
  };
  const editor = new EditorStatistics(() => worker as unknown as Worker);
  const text = 'கி'.repeat(25_000);
  const initial = editor.labels(text, 0, 0, 'none', DEFAULT_SETTINGS);
  const redundant = editor.labels(text, 1, 1, 'none', DEFAULT_SETTINGS);
  const latest = editor.labels(text, 2, 2, 'none', DEFAULT_SETTINGS);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, text);
  assert.equal(await redundant, undefined);
  worker.onmessage!({ data: { Column: 'Col 1' } });
  assert.deepEqual(await initial, { Column: 'Col 1' });
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text, undefined);
  assert.equal(messages[1].caret, 2);
  worker.onmessage!({ data: { Column: 'Col 2' } });
  assert.deepEqual(await latest, { Column: 'Col 2' });
});
