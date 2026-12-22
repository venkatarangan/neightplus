import assert from 'node:assert/strict';
import { test } from 'node:test';

import { markdownHtml, externalLink, isMarkdown } from './markdown.ts';
import { counts, findLiteral, offsetForLine, position, replaceLiteral, settingsFrom } from './writing.ts';

test('literal mixed-language search wraps in both directions', () => {
  const text = 'தமிழ் ABC தமிழ் abc';
  const first = findLiteral(text, 'தமிழ்', { start: 0, end: 0 }, false, true)!;
  const second = findLiteral(text, 'தமிழ்', first, false, true)!;
  assert.equal(text.slice(first.start, first.end), 'தமிழ்');
  assert.equal(text.slice(second.start, second.end), 'தமிழ்');
  assert.deepEqual(findLiteral(text, 'தமிழ்', second, false, true), first);
  assert.deepEqual(findLiteral(text, 'தமிழ்', first, true, true), second);
  assert.equal(findLiteral(text, 'ABC', { start: 9, end: 9 }, false, true)?.start, 6);
  assert.equal(findLiteral(text, 'ABC', { start: 9, end: 9 }, false, false)?.start, 16);
});

test('literal replace preserves code points and replacement dollar signs', () => {
  assert.deepEqual(replaceLiteral('A.$ கி A.$', 'A.$', '$&', true), { text: '$& கி $&', total: 2 });
  const text = 'e\u0301 é க\u0bc6\u0bbe';
  assert.equal(replaceLiteral(text, 'é', 'X', true).text, 'e\u0301 X க\u0bc6\u0bbe');
  assert.equal(text.normalize('NFC'), 'é é கொ');
});

test('counts and cursor position are based on graphemes and logical lines', () => {
  assert.deepEqual(counts('கி book\n😀'), { wordCount: 2, characterCount: 8 });
  assert.deepEqual(position('தமிழ்\nகி😀', 'தமிழ்\nகி😀'.length), { line: 2, column: 3 });
  assert.equal(offsetForLine('a\nதமிழ்\n', 3), 8);
  assert.equal(offsetForLine('one', 2), null);
  assert.equal(offsetForLine('one', 1.5), null);
});

test('settings restore supported values and reject broken values', () => {
  const settings = settingsFrom({ font: ' Georgia ', size: 26, autosave: 15, margin: 99, appearance: 'dark', wrap: false });
  assert.equal(settings.font, 'Georgia');
  assert.equal(settings.size, 26);
  assert.equal(settings.autosave, 15);
  assert.equal(settings.margin, 3);
  assert.equal(settings.appearance, 'dark');
  assert.equal(settings.wrap, false);
  assert.equal(settingsFrom({ autosave: 3 }).autosave, 5);
});

test('Markdown renders Tamil formatting and tables with no active HTML or image requests', () => {
  const text = '# தமிழ்\n\n**bold** [link](https://example.com)\n\n| Word | தமிழ் |\n| --- | --- |\n| hi | வணக்கம் |\n\n![remote](https://example.com/picture.png)\n\n<iframe src="https://example.com"></iframe>\n\n[unsupported](file:///tmp/example)';
  const html = markdownHtml(text);
  assert.match(html, /<h1 id="md-தமிழ்">தமிழ்<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<table>/);
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /\[Image: remote\]/);
  assert.doesNotMatch(html, /<img|<iframe|<[^>]+\ssrc=|href="file:/);
  assert.equal(externalLink('data:text/plain,hello'), false);
  assert.equal(externalLink('mailto:writer@example.com'), true);
  assert.equal(isMarkdown('குறிப்பு.MARKDOWN'), true);
});

test('Markdown extensions render Tamil table of contents, footnotes, definitions and safe code', () => {
  const text = '[TOC]\n\n# தமிழ்\n\n# தமிழ்\n\nA note[^test].\n\n[^test]: வணக்கம்\n\n'
    + 'Tamil\n: A language\n\nHTML has a title.\n\n*[HTML]: HyperText Markup Language\n\n'
    + '```javascript\nconst value = "<tag>";\n```';
  const html = markdownHtml(text);
  assert.ok(html.includes('href="#md-தமிழ்"') && html.includes('href="#md-தமிழ்-2"'));
  assert.match(html, /class="footnote-ref"/);
  assert.match(html, /<dd>A language<\/dd>/);
  assert.match(html, /<abbr title="HyperText Markup Language">HTML<\/abbr>/);
  assert.match(html, /hljs-keyword/);
  assert.ok(html.includes('&lt;tag&gt;') && !html.includes('<tag>'));
});

test('Markdown accepts formatting tags and author anchors while escaping active HTML', () => {
  const html = markdownHtml('[TOC]\n\n# Tamil {#தமிழ் .verse}\n\n[Jump](#தமிழ்) **<em>தமிழ்</em>**<br>H<sub>2</sub>O\n\n'
    + '<img src="https://example.com/img.png" onerror="test()">\n\n# Raw {onclick="test()"}');
  assert.match(html, /id="md-தமிழ்" class="md-class-verse"|class="md-class-verse" id="md-தமிழ்"/);
  assert.match(html, /href="#md-தமிழ்"/);
  assert.match(html, /<strong><em>தமிழ்<\/em><\/strong><br>/);
  assert.match(html, /H<sub>2<\/sub>O/);
  assert.doesNotMatch(html, /<img|<[^>]+ onclick=/);
});
