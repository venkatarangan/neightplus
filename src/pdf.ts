import pdfMake from 'pdfmake/build/pdfmake';
import type { Content, ContentText, TableCell } from 'pdfmake/interfaces';
import { markdownTokens, type Heading, type ImageData } from './markdown';
import { applyPdfFaces, preparePdfFaces, type InstalledPdfFace, type PdfVariant } from './pdf-fonts';
import regularFont from './fonts/NotoSansTamil-Regular.ttf?inline';
import boldFont from './fonts/NotoSansTamil-Bold.ttf?inline';

type Token = ReturnType<typeof markdownTokens>[number];

function inlines(tokens: Token[]): Content[] {
  const content: Content[] = [];
  let bold = 0;
  let emphasis = 0;
  let struck = 0;
  let marked = 0;
  let underlined = 0;
  let subscript = 0;
  let superscript = 0;
  let link: string | undefined;
  for (const token of tokens) {
    switch (token.type) {
      case 'strong_open': bold++; break;
      case 'strong_close': bold--; break;
      case 'em_open': emphasis++; break;
      case 'em_close': emphasis--; break;
      case 's_open': struck++; break;
      case 's_close': struck--; break;
      case 'mark_open': marked++; break;
      case 'mark_close': marked--; break;
      case 'u_open': underlined++; break;
      case 'u_close': underlined--; break;
      case 'sub_open': subscript++; break;
      case 'sub_close': subscript--; break;
      case 'sup_open': superscript++; break;
      case 'sup_close': superscript--; break;
      case 'task_checkbox': content.push(token.content === 'x' ? '[x] ' : '[ ] '); break;
      case 'footnote_ref':
        content.push({ text: `[${Number(token.meta!.id) + 1}]`, sup: true, linkToDestination: `note-${Number(token.meta!.id) + 1}` });
        break;
      case 'link_open': {
        const href = token.attrGet('href');
        link = typeof href === 'string' ? href : undefined;
        break;
      }
      case 'link_close': link = undefined; break;
      case 'softbreak': content.push(' '); break;
      case 'hardbreak': content.push('\n'); break;
      case 'image': content.push(token.content ? `[Image: ${token.content}]` : '[Image]'); break;
      case 'text': case 'code_inline': {
        const run: ContentText = { text: token.content };
        if (link?.startsWith('#')) {
          try {
            const id = decodeURIComponent(link.slice(1));
            run.linkToDestination = id.startsWith('md-') ? id : `md-${id}`;
          } catch { /* Keep malformed fragments as plain text. */ }
        } else if (link) run.link = link;
        if (bold) run.bold = true;
        if (link) run.color = '#174577';
        if (emphasis) run.italics = true;
        if (link || underlined > 0) run.decoration = 'underline';
        if (struck) run.decoration = 'lineThrough';
        if (marked) run.background = '#ffeb85';
        if (subscript > 0) run.sub = true;
        if (superscript > 0) run.sup = true;
        if (token.type === 'code_inline') run.background = '#eeeeee';
        content.push(run);
        break;
      }
    }
  }
  return content;
}

function formattedMarkdown(text: string, images: Record<string, ImageData>): Content[] {
  const tokens = markdownTokens(text);
  let index = 0;

  function paragraphs(until?: string): Content[] {
    const out: Content[] = [];
    while (index < tokens.length) {
      const token = tokens[index++];
      if (token.type === until) break;
      switch (token.type) {
        case 'paragraph_open':
          out.push({ stack: paragraphs('paragraph_close'), margin: [0, 0, 0, token.hidden ? 0 : 8] });
          break;
        case 'heading_open': {
          const size = [26, 22, 18, 16, 14, 13][Number(token.tag.slice(1)) - 1];
          const heading = { id: token.attrGet('id') ?? undefined, text: inlines(tokens[index].children ?? []) };
          index += 2;
          out.push({ ...heading, fontSize: size, bold: true, margin: [0, 9, 0, 6] });
          break;
        }
        case 'table_of_contents':
          for (const entry of token.meta!.headings as Heading[]) {
            out.push({ text: entry.text, linkToDestination: entry.id, color: '#174577', margin: [(entry.level - 1) * 12, 0, 0, 4] });
          }
          break;
        case 'dt_open':
          out.push({ stack: paragraphs('dt_close'), bold: true, margin: [0, 5, 0, 0] });
          break;
        case 'dd_open':
          out.push({ stack: paragraphs('dd_close'), margin: [14, 0, 0, 4] });
          break;
        case 'footnote_open': {
          const number = Number(token.meta!.id) + 1;
          out.push({ stack: [{ id: `note-${number}`, text: `[${number}]`, bold: true }, ...paragraphs('footnote_close')], fontSize: 10 });
          break;
        }
        case 'inline': {
          let runs: Token[] = [];
          for (const child of token.children ?? []) {
            const image = child.type === 'image' && images[String(child.attrGet('src'))];
            if (image && /^image\/(?:jpeg|png)$/.test(image.mime)) {
              if (runs.length) out.push({ text: inlines(runs) });
              runs = [];
              out.push({ image: `data:${image.mime};base64,${image.encoded}`, fit: [460, 510], margin: [0, 4, 0, 6] });
            } else runs.push(child);
          }
          if (runs.length) out.push({ text: inlines(runs) });
          break;
        }
        case 'blockquote_open':
          out.push({ stack: paragraphs('blockquote_close'), color: '#4d4d4d', margin: [15, 3, 0, 6] });
          break;
        case 'fence': case 'code_block':
          out.push({ text: token.content.replace(/\n$/, ''), fontSize: 11, background: '#eeeeee', margin: [4, 3, 4, 8] });
          break;
        case 'bullet_list_open': case 'ordered_list_open': {
          const ordered = token.type === 'ordered_list_open';
          const items: Content[] = [];
          while (tokens[index]?.type === 'list_item_open') {
            index++;
            items.push({ stack: paragraphs('list_item_close') });
          }
          index++;
          out.push(ordered ? { ol: items, start: Number(token.attrGet('start') ?? 1), margin: [0, 0, 0, 8] }
            : { ul: items, margin: [0, 0, 0, 8] });
          break;
        }
        case 'table_open': {
          const rows: TableCell[][] = [];
          let isHeader = false;
          let headerRows = 0;
          while (index < tokens.length) {
            const next = tokens[index++];
            if (next.type === 'table_close') break;
            if (next.type === 'thead_open') isHeader = true;
            if (next.type === 'thead_close') isHeader = false;
            if (next.type === 'tr_open') {
              rows.push([]);
              if (isHeader) headerRows++;
            }
            if (next.type === 'th_open' || next.type === 'td_open') {
              rows.at(-1)?.push({ stack: paragraphs(next.type === 'th_open' ? 'th_close' : 'td_close'), bold: isHeader });
            }
          }
          if (rows[0]?.length) out.push({
            table: { headerRows, widths: rows[0].map(() => '*'), body: rows },
            layout: 'lightHorizontalLines', margin: [0, 3, 0, 8],
          });
          break;
        }
        case 'hr':
          out.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 493, y2: 0, lineColor: '#999999' }], margin: [0, 6, 0, 8] });
          break;
      }
    }
    return out;
  }

  return paragraphs();
}

async function pdfImages(images: Record<string, ImageData>) {
  const compatible: Record<string, ImageData> = Object.create(null);
  for (const [address, image] of Object.entries(images)) {
    if (/^image\/(png|jpeg)$/.test(image.mime)) {
      compatible[address] = image;
      continue;
    }
    if (!/^image\/(gif|webp)$/.test(image.mime)) continue;
    try {
      const blob = new Blob([Uint8Array.from(atob(image.encoded), unit => unit.charCodeAt(0))], { type: image.mime });
      const bitmap = await createImageBitmap(blob);
      try {
        const scale = Math.min(1, 1840 / bitmap.width, 2040 / bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const drawing = canvas.getContext('2d');
        if (!drawing) continue;
        drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const png = canvas.toDataURL('image/png');
        if (png.startsWith('data:image/png;base64,')) {
          compatible[address] = { mime: 'image/png', encoded: png.slice(png.indexOf(',') + 1) };
        }
      } finally { bitmap.close(); }
    } catch { /* An undecodable image retains its alt text. */ }
  }
  return compatible;
}

export async function createPdf(
  text: string, markdown: boolean, title: string, size: number, spacing: number, images: Record<string, ImageData> = {},
  typography?: { faces: Partial<Record<PdfVariant, InstalledPdfFace>>; italic: boolean },
) {
  const exportImages = markdown ? await pdfImages(images) : {};
  const system = preparePdfFaces(typography?.faces ?? {});
  pdfMake.addVirtualFileSystem({
    'NotoSansTamil-Regular.ttf': regularFont.slice(regularFont.indexOf(',') + 1),
    'NotoSansTamil-Bold.ttf': boldFont.slice(boldFont.indexOf(',') + 1),
    ...system.files,
  });
  pdfMake.addFonts({
    NotoTamil: {
      normal: 'NotoSansTamil-Regular.ttf',
      bold: 'NotoSansTamil-Bold.ttf',
      italics: 'NotoSansTamil-Regular.ttf',
      bolditalics: 'NotoSansTamil-Bold.ttf',
    },
    ...system.fonts,
  });

  async function render(useInstalled: boolean) {
    const content: Content[] = markdown ? formattedMarkdown(text, exportImages) : [{ text: title, bold: true, margin: [0, 0, 0, 12] }, { text }];
    const styled = useInstalled ? applyPdfFaces(content, system.faces, { bold: false, italics: typography?.italic ?? false }) : { content, substituted: Boolean(typography) };
    const pdf = pdfMake.createPdf({
      info: { title },
      version: '1.5',
      pageSize: 'A4',
      pageMargins: 51,
      defaultStyle: { font: 'NotoTamil', fontSize: Math.min(size, 22), lineHeight: spacing / 1.25, italics: typography?.italic ?? false },
      footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: 'right', font: 'NotoTamil', fontSize: 9, bold: false, italics: false, margin: [0, 10, 51, 0] }),
      content: styled.content.length ? styled.content : [{ text: '' }],
    });
    return { bytes: await pdf.getBuffer(), substituted: styled.substituted };
  }

  try {
    if (system.faces.size) {
      try { return await render(true); }
      catch { /* Some platform fonts cannot be subsetted by PDFKit. */ }
    }
    return await render(false);
  } finally {
    pdfMake.addVirtualFileSystem(Object.fromEntries(Object.keys(system.files).map(name => [name, ''])));
    pdfMake.clearFonts();
  }
}
