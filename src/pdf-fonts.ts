import { create, type Font } from 'fontkit';
import type { Content, ContentText, TableCell, TFontDictionary, TFontVariantSource } from 'pdfmake/interfaces';

export type PdfVariant = 'normal' | 'bold' | 'italics' | 'bolditalics';
export type InstalledPdfFace = { encoded: string; postscriptName?: string | null };
type RegisteredFace = { label: string; font: Font };

export function preparePdfFaces(installed: Partial<Record<PdfVariant, InstalledPdfFace>>) {
  const fonts: TFontDictionary = {};
  const files: Record<string, string> = {};
  const faces = new Map<PdfVariant, RegisteredFace>();
  for (const [variant, file] of Object.entries(installed) as [PdfVariant, InstalledPdfFace][]) {
    try {
      const binary = Uint8Array.from(atob(file.encoded), character => character.charCodeAt(0));
      const font = create(binary, file.postscriptName ?? null);
      if (!font || !('hasGlyphForCodePoint' in font)) continue;
      const label = `Editor-${variant}`;
      const name = `${label}.font`;
      const source: TFontVariantSource = file.postscriptName ? [name, file.postscriptName] : name;
      fonts[label] = { normal: source, bold: source, italics: source, bolditalics: source };
      files[name] = file.encoded;
      faces.set(variant, { label, font });
    } catch { /* Unsupported system formats use the bundled face. */ }
  }
  return { fonts, files, faces };
}

const graphemes = new Intl.Segmenter('ta', { granularity: 'grapheme' });
type FontStyle = { bold: boolean; italics: boolean };

export function applyPdfFaces(content: Content[], faces: ReadonlyMap<PdfVariant, RegisteredFace>, defaults: FontStyle) {
  let substituted = false;
  const coverage = new Map<Font, Map<string, boolean>>();

  function selectFace(text: string, style: FontStyle): ContentText[] {
    const variant = style.bold ? (style.italics ? 'bolditalics' : 'bold') : (style.italics ? 'italics' : 'normal');
    const face = faces.get(variant);
    if (!face) {
      if (text.trim()) substituted = true;
      return [{ text, font: 'NotoTamil' }];
    }

    let glyphs = coverage.get(face.font);
    if (!glyphs) { glyphs = new Map(); coverage.set(face.font, glyphs); }
    const runs: ContentText[] = [];
    for (const { segment } of graphemes.segment(text)) {
      const compatible = Array.from(segment).every(character => {
        if (/^\p{White_Space}$/u.test(character) || /^[\u200c\u200d\ufe0e\ufe0f]$/.test(character)) return true;
        const cached = glyphs.get(character);
        if (cached !== undefined) return cached;
        const supported = face.font.hasGlyphForCodePoint(character.codePointAt(0)!);
        glyphs.set(character, supported);
        return supported;
      });
      const font = compatible ? face.label : 'NotoTamil';
      if (!compatible) substituted = true;
      const previous = runs.at(-1);
      if (previous && previous.font === font && typeof previous.text === 'string') previous.text += segment;
      else runs.push({ text: segment, font });
    }
    return runs;
  }

  function styleContent(node: Content, parent: FontStyle): Content {
    if (typeof node === 'string') return { text: selectFace(node, parent) };
    if (typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(child => styleContent(child, parent));

    const current = {
      bold: 'bold' in node ? node.bold ?? parent.bold : parent.bold,
      italics: 'italics' in node ? node.italics ?? parent.italics : parent.italics,
    };
    const styleChild = (child: Content) => styleContent(child, current);
    if ('text' in node && node.text !== undefined) {
      const text = typeof node.text === 'string' ? selectFace(node.text, current) : styleChild(node.text);
      return { ...node, text } as Content;
    }
    if ('stack' in node && node.stack) return { ...node, stack: node.stack.map(styleChild) };
    if ('ul' in node && node.ul) return { ...node, ul: node.ul.map(styleChild) };
    if ('ol' in node && node.ol) return { ...node, ol: node.ol.map(styleChild) };
    if ('table' in node && node.table) {
      return { ...node, table: { ...node.table, body: node.table.body.map(row => row.map(cell => styleChild(cell as Content) as TableCell)) } };
    }
    return node;
  }

  return { content: content.map(node => styleContent(node, defaults)), substituted };
}
