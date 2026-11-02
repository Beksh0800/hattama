// Выгрузка в Word: протокол проверки и сам текст документа
import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { Doc } from './api';
import type { Protocol } from './protocolData';

const FONT = 'Times New Roman';
const border = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
const borders = { top: border, bottom: border, left: border, right: border };

const p = (text: string, opts: { bold?: boolean; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
  new Paragraph({
    alignment: opts.align,
    spacing: { after: 80 },
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ?? 22, font: FONT })],
  });

const cell = (text: string, bold = false, width?: number) =>
  new TableCell({ borders, width: width ? { size: width, type: WidthType.PERCENTAGE } : undefined, children: [p(text, { bold, size: 20 })] });

const table = (header: string[], rows: string[][], widths?: number[]) =>
  new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, true, widths?.[i])) }),
      ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, false, widths?.[i])) })),
    ],
  });

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Labels {
  title: string;
  subtitle: string;
  field: string;
  value: string;
  filters: string;
  fixes: string;
  timing: string;
  total: string;
  memo: string;
  textTitle: string;
  issueHeader: string[];
  filterHeader: string[];
}

export async function downloadProtocolDocx(doc: Doc, protocol: Protocol, l: Labels) {
  const children = [
    p(l.title, { bold: true, size: 28, align: AlignmentType.CENTER }),
    p(l.subtitle, { size: 18, align: AlignmentType.CENTER }),
    table([l.field, l.value], protocol.rows.map((r) => [r.field, r.value]), [30, 70]),
    new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240 }, children: [new TextRun({ text: l.filters, bold: true, font: FONT, size: 24 })] }),
    table(l.filterHeader, protocol.filters.map((f) => [`${f.code} ${f.name}`, f.result, f.note, f.by]), [22, 14, 44, 20]),
    new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240 }, children: [new TextRun({ text: l.fixes, bold: true, font: FONT, size: 24 })] }),
    protocol.issues.length
      ? table(l.issueHeader, protocol.issues.map((i) => [String(i.n), `${i.filter} · ${i.severity}`, i.before, i.after, i.source]), [6, 14, 27, 27, 26])
      : p('—'),
    new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240 }, children: [new TextRun({ text: l.timing, bold: true, font: FONT, size: 24 })] }),
    table([l.field, l.value], [...protocol.timing.map((r) => [r.label, r.value]), [l.total, protocol.total]], [60, 40]),
    p(l.memo, { size: 18 }),
    new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: l.textTitle, bold: true, font: FONT, size: 24 })] }),
    ...doc.text.split('\n').map((line) => p(line)),
  ];
  const file = new Document({ creator: 'ZHI-Hattama', title: `${doc.code} ${l.title}`, sections: [{ children }] });
  download(await Packer.toBlob(file), `${doc.code}_hattama.docx`);
}

export async function downloadTextDocx(doc: Doc) {
  const file = new Document({
    creator: 'ZHI-Hattama',
    title: doc.title,
    sections: [{ children: doc.text.split('\n').map((line) => p(line, { size: 28 })) }],
  });
  download(await Packer.toBlob(file), `${doc.code}.docx`);
}
