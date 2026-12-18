// Reads the PDF417 barcode on the back of a US driver license or state ID (AAMVA format).
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

prepareZXingModule({
  overrides: { locateFile: (path) => (path.endsWith('.wasm') ? '/notary/app/vendor/zxing_reader.wasm' : path) },
});

function aamvaDate(value, country) {
  if (!value || !/^\d{8}$/.test(value)) return null;
  // US cards write dates as MMDDCCYY; Canadian cards as CCYYMMDD.
  const iso = country === 'CAN'
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
    : `${value.slice(4, 8)}-${value.slice(0, 2)}-${value.slice(2, 4)}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

export function parseAamva(text) {
  if (!text || !(text.includes('ANSI') || text.includes('AAMVA'))) return null;
  const fields = {};
  // The first element of each subfile follows its two-letter type (DL or ID); put it on its own line.
  const lines = text.replace(/(\d)(DL|ID)(?=D[A-Z]{2})/g, '$1\n').split(/[\n\r\u001e]+/);
  for (const line of lines) {
    const match = line.match(/^(D[A-Z]{2})(.*)$/);
    if (match && !fields[match[1]]) fields[match[1]] = match[2].trim();
  }
  const country = fields.DCG || 'USA';
  const first = fields.DAC || (fields.DCT ? fields.DCT.split(/[ ,]/)[0] : '');
  const last = fields.DCS || '';
  const number = fields.DAQ || '';
  if (!last || !number) return null;
  return {
    first_name: first,
    middle_name: fields.DAD && fields.DAD !== 'NONE' ? fields.DAD : '',
    last_name: last,
    full_name: [first, fields.DAD && fields.DAD !== 'NONE' ? fields.DAD : '', last].filter(Boolean).join(' '),
    birth_date: aamvaDate(fields.DBB, country),
    expires: aamvaDate(fields.DBA, country),
    issued: aamvaDate(fields.DBD, country),
    id_last4: number.slice(-4),
    issuer: fields.DAJ || '',
    address: [fields.DAG, fields.DAI, fields.DAJ, (fields.DAK || '').slice(0, 5)].filter(Boolean).join(', '),
    id_type: fields.DCA && fields.DCA !== 'NONE' ? 'Driver license' : 'State ID',
  };
}

export async function readIdBack(file) {
  const results = await readBarcodes(file, { formats: ['PDF417'], tryHarder: true, tryRotate: true, maxNumberOfSymbols: 1 });
  for (const result of results) {
    const parsed = parseAamva(result.text);
    if (parsed) return parsed;
  }
  return null;
}
