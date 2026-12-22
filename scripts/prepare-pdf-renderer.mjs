import { readFileSync, writeFileSync } from 'node:fs';

const browserRenderer = new URL('../node_modules/pdfmake/build/pdfmake.js', import.meta.url);
const renderText = '      this.pdfDocument.text(inline.text, x + inline.x, shiftedY, options);';
const body = String.raw`      // NeightPlus Tamil text extraction
      const neightActualText = /[\u0B80-\u0BFF]/u.test(inline.text);
      if (neightActualText) this.pdfDocument.markContent('Span', { actual: inline.text });
      try {
  ${renderText}
      } finally {
        if (neightActualText) this.pdfDocument.endMarkedContent();
      }`;

// pdfmake lays out Tamil correctly, but its renderer sends shaped glyphs to
// PDFKit without the source sequence. Record logical Tamil inside each drawn
// span, after line breaking, so PDF readers can copy and search those letters.
const source = readFileSync(browserRenderer, 'utf8');
if (!source.includes(body)) {
  if (source.split(renderText).length !== 2) {
    throw new Error('Review the NeightPlus Tamil text extraction patch for this pdfmake version.');
  }
  writeFileSync(browserRenderer, source.replace(renderText, body));
}
