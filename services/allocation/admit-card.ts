import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

type Card = {
  candidateId: string;
  credential: string;
  centre: string;
  district: string;
  shift: string;
  seat: number;
  revision: number;
};

export async function renderAdmitCard(card: Card, origin: string, portrait?: Buffer) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('ParikshaHub Examination Admit Card');
  pdf.setAuthor('Saptagiri State Recruitment Board');
  pdf.setSubject([card.centre, card.district, card.shift].join(' / '));
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.15, 0.25);
  const muted = rgb(0.25, 0.34, 0.43);
  const pale = rgb(0.92, 0.95, 0.98);
  const accent = rgb(0.91, 0.73, 0.39);
  const charset = new Set(regular.getCharacterSet());
  const printable = (value: string) => Array.from(value, character => {
    const point = character.codePointAt(0) ?? 0;
    return charset.has(point) ? character : '?';
  }).join('');

  page.drawRectangle({ x: 0, y: 677, width: page.getWidth(), height: 165, color: ink });
  page.drawRectangle({ x: 0, y: 674, width: page.getWidth(), height: 3, color: accent });
  page.drawText('SAPTAGIRI STATE RECRUITMENT BOARD', { x: 42, y: 784, size: 11, font: bold, color: accent });
  page.drawText('Examination admit card', { x: 42, y: 735, size: 29, font: bold, color: rgb(1, 1, 1) });
  page.drawText('Card revision ' + card.revision, { x: 42, y: 706, size: 12, font: regular, color: pale });

  const left = 42;
  const valueX = 171;
  const valueWidth = 370;
  let y = 623;
  const rows: [string, string][] = [
    ['Candidate ID', card.candidateId], ['Centre', card.centre], ['District', card.district],
    ['Shift', card.shift], ['Seat number', String(card.seat)], ['Credential', card.credential],
  ];
  for (const [label, raw] of rows) {
    let value = '';
    let line = '';
    let lines = 1;
    for (const char of printable(raw)) {
      if (regular.widthOfTextAtSize(line + char, 11) > valueWidth) {
        value += line + '\n';
        line = '';
        lines++;
      }
      line += char;
    }
    value += line;
    page.drawText(label, { x: left, y, size: 11, font: bold, color: muted });
    page.drawText(value, { x: valueX, y, size: 11, lineHeight: 15, font: regular, color: ink });
    y -= 28 + (lines - 1) * 15;
  }
  const codeY = y - 166;
  const qrUrl = new URL('/verify/card/' + card.credential, origin);
  const qr = await pdf.embedPng(await QRCode.toBuffer(qrUrl.href, { width: 280, errorCorrectionLevel: 'M' }));
  page.drawRectangle({ x: left, y: codeY, width: 507, height: 150, color: pale });
  page.drawImage(qr, { x: left + 8, y: codeY + 8, width: 134, height: 134 });
  page.drawText('Verify this card online', { x: 210, y: codeY + 108, size: 16, font: bold, color: ink });
  page.drawText('Scan the QR code before accepting this card.', {
    x: 210, y: codeY + 80, size: 11, font: regular, color: muted,
  });
  page.drawText('A centre change can revoke a downloaded copy.', {
    x: 210, y: codeY + 60, size: 11, font: regular, color: muted,
  });
  if (portrait) {
    const photo = portrait[0] === 0xff ? await pdf.embedJpg(portrait) : await pdf.embedPng(portrait);
    const dimensions = photo.scaleToFit(108, 120);
    page.drawImage(photo, { x: 42, y: codeY - dimensions.height - 18, ...dimensions });
  }
  page.drawText('ParikshaHub', { x: left, y: 52, size: 10, font: bold, color: muted });
  return Buffer.from(await pdf.save());
}
