// Builds the notarized PDF: the signed document, one notarial certificate page per seal, and the notary's
// digital signature with their own certificate file, which never leaves their device.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { certificateBody } from './certificates.js';
import { Buffer } from 'buffer';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';

async function embedImage(pdf, dataUrl) {
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  return dataUrl.startsWith('data:image/png') ? pdf.embedPng(bytes) : pdf.embedJpg(bytes);
}

function wrapText(text, font, size, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

function joinNames(names) {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function certificateText({ form, details, state, signerNames, notaryName, date, county }) {
  const when = date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const venue = `State of ${state}\nCounty of ${county}`;
  const body = certificateBody(form, details, joinNames(signerNames), when, signerNames.length > 1);
  return `${venue}\n\n${body}\n\nThis notarial act was an online notarization performed by means of audio-video communication. ${notaryName}, Notary Public, State of ${state}.`;
}

// marks: [{ page, x, y, w, h, image?, text? }] in normalized page coordinates (top-left origin).
export async function composeNotarized({ original, marks, certificate, seal, notarySignature, notary, count = 1 }) {
  const pdf = await PDFDocument.load(original, { updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();

  for (const mark of marks) {
    const page = pages[mark.page - 1];
    if (!page) continue;
    const { width, height } = page.getSize();
    const x = mark.x * width;
    const w = mark.w * width;
    const hgt = mark.h * height;
    const y = height - mark.y * height - hgt;
    if (mark.image) {
      page.drawImage(await embedImage(pdf, mark.image), { x, y, width: w, height: hgt });
    } else if (mark.text) {
      const size = 9;
      wrapText(mark.text, font, size, w).forEach((line, i) => {
        page.drawText(line, { x, y: y + hgt - size * (i + 1) * 1.2, size, font, color: rgb(0.04, 0.16, 0.42) });
      });
    }
  }

  // One notarial certificate page per seal the signer asked for.
  const sealImage = await embedImage(pdf, seal);
  const sigImage = await embedImage(pdf, notarySignature);
  const total = Math.max(1, Math.min(10, Number(count) || 1));
  for (let n = 1; n <= total; n += 1) {
    const cert = pdf.addPage([612, 792]);
    let cursor = 730;
    cert.drawText('NOTARIAL CERTIFICATE', { x: 72, y: cursor, size: 16, font: bold, color: rgb(0.03, 0.11, 0.24) });
    if (total > 1) cert.drawText(`${n} of ${total}`, { x: 480, y: cursor, size: 11, font, color: rgb(0.4, 0.4, 0.4) });
    cursor -= 34;
    for (const line of wrapText(certificate, font, 11, 468)) {
      cert.drawText(line, { x: 72, y: cursor, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
      cursor -= 16;
    }
    cursor -= 24;
    const sealH = 110;
    const sealW = sealH * (sealImage.width / sealImage.height);
    cert.drawImage(sealImage, { x: 72, y: cursor - sealH, width: Math.min(sealW, 260), height: sealH });
    const sigH = 50;
    cert.drawImage(sigImage, { x: 340, y: cursor - sigH, width: Math.min(sigH * (sigImage.width / sigImage.height), 200), height: sigH });
    cert.drawLine({ start: { x: 340, y: cursor - sigH - 4 }, end: { x: 540, y: cursor - sigH - 4 }, thickness: 0.8 });
    const details = [
      notary.legal_name,
      `Notary Public, State of ${notary.state_name}`,
      `Commission No. ${notary.online_commission_number || notary.commission_number}`,
      `Commission expires ${notary.commission_expires}`,
    ];
    details.forEach((line, i) => cert.drawText(line, { x: 340, y: cursor - sigH - 20 - i * 14, size: 10, font }));
    cursor -= sealH + 90;
    cert.drawText(`Document reference ${notary.request_id}`, { x: 72, y: Math.max(cursor, 60), size: 8, font, color: rgb(0.4, 0.4, 0.4) });
  }

  pdf.setProducer('Insurance Capitol & Notary');
  pdf.setModificationDate(new Date());
  return pdf;
}

export async function signWithCertificate(pdf, p12Bytes, passphrase, { name, location }) {
  pdflibAddPlaceholder({
    pdfDoc: pdf,
    reason: 'Online notarization',
    contactInfo: 'Insurance Capitol & Notary',
    name,
    location,
    signatureLength: 16384,
  });
  const unsigned = await pdf.save({ useObjectStreams: false });
  const signer = new P12Signer(Buffer.from(p12Bytes), { passphrase });
  const signed = await new SignPdf().sign(Buffer.from(unsigned), signer);
  return new Uint8Array(signed);
}
