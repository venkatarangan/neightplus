import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pdfMake from 'pdfmake/build/pdfmake.js';
import { applyPdfFaces, preparePdfFaces } from './pdf-fonts.ts';

test('PDF font selection retains a real italic face and falls back for a full Tamil grapheme', () => {
  const roboto = new URL('../node_modules/pdfmake/fonts/Roboto/Roboto-Italic.ttf', import.meta.url);
  const { faces } = preparePdfFaces({ italics: { encoded: readFileSync(roboto).toString('base64') } });
  const result = applyPdfFaces([{ text: 'Hello கௌ world', italics: true }], faces, { bold: false, italics: false });
  assert.deepEqual(result, { content: [{ italics: true, text: [
    { text: 'Hello ', font: 'Editor-italics' },
    { text: 'கௌ', font: 'NotoTamil' },
    { text: ' world', font: 'Editor-italics' },
  ] }], substituted: true });
});

test('the packaged renderer records logical Tamil when a vowel is drawn before its consonant', async () => {
  const font = new URL('./fonts/NotoSansTamil-Regular.ttf', import.meta.url);
  pdfMake.addVirtualFileSystem({ 'test-tamil.ttf': readFileSync(font).toString('base64') });
  pdfMake.addFonts({ TestTamil: { normal: 'test-tamil.ttf' } });
  const bytes = await pdfMake.createPdf({
    version: '1.5', compress: false, defaultStyle: { font: 'TestTamil' }, content: ['கௌ'],
  }).getBuffer();
  const actualText = Buffer.concat([Buffer.from('/ActualText ('), Buffer.from([0xfe, 0xff, 0x0b, 0x95, 0x0b, 0xcc]), Buffer.from(')')]);
  assert.ok(Buffer.from(bytes).includes(actualText));
});
