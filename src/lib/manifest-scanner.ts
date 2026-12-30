import type { BookingDocCategory } from './firebase';
import { apiFetch } from './api-fetch.ts';

export interface ScannedJamaahCandidate {
  fullName: string;
  passportNumber: string;
  visaNumber: string;
  voucherCode: string;
  nationality: string;
  gender: 'M' | 'F' | '';
  dateOfBirth: string;
  passportExpiry: string;
  roomType: string;
  phone: string;
  notes: string;
  confidence: number;
  sourceRow?: number;
}

export interface ManifestScanResult {
  format: 'XLSX' | 'CSV' | 'PDF' | 'IMAGE';
  detectedColumns: string[];
  entries: ScannedJamaahCandidate[];
  ocrSummary?: {
    pagesTotal: number;
    engines: string[];
    meanConfidence: number | null;
  };
  rawPreviewLines: string[];
}

export function cleanManifestText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizeManifestGender(raw: unknown): 'M' | 'F' | '' {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return '';
  if (
    s === 'M' ||
    s === 'L' ||
    s === 'LK' ||
    s === 'MR' ||
    s === 'TN' ||
    s === 'MALE' ||
    s === 'LAKI' ||
    s === 'LAKI-LAKI' ||
    s === 'PRIA'
  ) {
    return 'M';
  }
  if (
    s === 'F' ||
    s === 'P' ||
    s === 'PR' ||
    s === 'MRS' ||
    s === 'MS' ||
    s === 'MISS' ||
    s === 'NY' ||
    s === 'NN' ||
    s === 'FEMALE' ||
    s === 'PEREMPUAN' ||
    s === 'WANITA'
  ) {
    return 'F';
  }
  return '';
}

const MONTHS_MAP: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MEI: '05',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AGU: '08',
  AUG: '08',
  SEP: '09',
  OKT: '10',
  OCT: '10',
  NOV: '11',
  DES: '12',
  DEC: '12',
};

export function normalizeManifestDate(raw: unknown): string {
  if (raw == null || raw === '') return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 90000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoPrefix = s.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoPrefix) return isoPrefix[1];

  const ymdSlash = s.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }

  const dmy = s.match(/^(\d{1,2})[\/\-.\s](\d{1,2})[\/\-.\s](\d{2,4})$/);
  if (dmy) {
    let year = Number(dmy[3]);
    if (dmy[3].length === 2) {
      year += year >= 40 ? 1900 : 2000;
    }
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const dMonY = s.toUpperCase().match(/^(\d{1,2})[\s\-\/]([A-Z]{3})[\s\-\/](\d{2,4})$/);
  if (dMonY && MONTHS_MAP[dMonY[2]]) {
    let year = Number(dMonY[3]);
    if (dMonY[3].length === 2) {
      year += year >= 40 ? 1900 : 2000;
    }
    return `${String(year).padStart(4, '0')}-${MONTHS_MAP[dMonY[2]]}-${dMonY[1].padStart(2, '0')}`;
  }

  return cleanManifestText(s, 30);
}

function mrzDateToIso(yymmdd: string, kind: 'dob' | 'exp'): string {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const nowYy = Number(new Date().toISOString().slice(2, 4));
  const year =
    kind === 'dob'
      ? yy > nowYy
        ? 1900 + yy
        : 2000 + yy
      : 2000 + yy;
  return `${year}-${mm}-${dd}`;
}

export function parseCsvBufferToRows(input: Buffer | string): string[][] {
  const rawText = (typeof input === 'string' ? input : input.toString('utf8'))
    .replace(/^\uFEFF/, '');
  if (!rawText.trim()) return [];

  // Detect separator from first non-empty line outside quotes
  const firstLine = rawText.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter =
    semiCount > commaCount && semiCount >= tabCount
      ? ';'
      : tabCount > commaCount
      ? '\t'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (rawText[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (rawText[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

type FieldKey =
  | 'fullName'
  | 'givenName'
  | 'surname'
  | 'passportNumber'
  | 'visaNumber'
  | 'voucherCode'
  | 'nationality'
  | 'gender'
  | 'dateOfBirth'
  | 'passportExpiry'
  | 'roomType'
  | 'phone'
  | 'notes'
  | 'rowNo';

function classifyColumnHeader(headerRaw: string): FieldKey | null {
  const h = headerRaw.toLowerCase().replace(/[_.\-\/]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h) return null;
  if (/^(no|no\.?|#|urut|seq|nomor)$/.test(h)) return 'rowNo';
  if (
    h.includes('passport') ||
    h.includes('paspor') ||
    h === 'pp no' ||
    h === 'no pp'
  ) {
    if (h.includes('exp') || h.includes('berlaku') || h.includes('valid') || h.includes('doi')) {
      return 'passportExpiry';
    }
    if (h.includes('issue') || h.includes('terbit')) return null;
    return 'passportNumber';
  }
  if (h.includes('expir') || h.includes('tgl exp') || h.includes('masa berlaku') || h === 'doe') {
    return 'passportExpiry';
  }
  if (h.includes('visa') || h.includes('mofa') || h.includes('enjaz')) return 'visaNumber';
  if (
    h.includes('voucher') ||
    h.includes('spj') ||
    h.includes('pnr') ||
    h.includes('kode booking') ||
    h.includes('ref')
  ) {
    return 'voucherCode';
  }
  if (h.includes('first name') || h.includes('given') || h.includes('nama depan')) return 'givenName';
  if (h.includes('last name') || h.includes('surname') || h.includes('nama belakang')) return 'surname';
  if (
    h.includes('nama') ||
    h.includes('full name') ||
    h.includes('fullname') ||
    h.includes('jamaah') ||
    h.includes('passenger') ||
    h.includes('pilgrim') ||
    h === 'name' ||
    h === 'pax name'
  ) {
    return 'fullName';
  }
  if (h.includes('nation') || h.includes('warga') || h.includes('wn') || h.includes('negara') || h.includes('country')) {
    return 'nationality';
  }
  if (
    h === 'jk' ||
    h === 'l/p' ||
    h === 'l p' ||
    h === 'lp' ||
    h.includes('gender') ||
    h.includes('kelamin') ||
    h === 'sex' ||
    h.includes('title')
  ) {
    return 'gender';
  }
  if (h.includes('lahir') || h.includes('birth') || h === 'dob' || h === 'ttl') {
    return 'dateOfBirth';
  }
  if (h.includes('room') || h.includes('kamar') || h.includes('bed')) {
    return 'roomType';
  }
  if (h.includes('hp') || h.includes('phone') || h.includes('telp') || h.includes('wa') || h.includes('mobile')) {
    return 'phone';
  }
  if (h.includes('note') || h.includes('catatan') || h.includes('ket') || h.includes('remark') || h.includes('mahram')) {
    return 'notes';
  }
  return null;
}

const SKIP_NAME_VALUES = new Set([
  'total',
  'subtotal',
  'grand total',
  'jumlah',
  'no',
  'nama',
  'nama jamaah',
  'full name',
  'name',
  'passenger name',
]);

export function parseJamaahManifestFromSpreadsheetRows(
  rows: unknown[][],
  ctx: { docCategory: BookingDocCategory; fileName?: string }
): { detectedColumns: string[]; entries: ScannedJamaahCandidate[] } {
  const stringRows = rows
    .map((r) => (Array.isArray(r) ? r.map((c) => (c == null ? '' : String(c).trim())) : []))
    .filter((r) => r.some((cell) => cell.length > 0));

  if (!stringRows.length) {
    return { detectedColumns: [], entries: [] };
  }

  let headerRowIdx = -1;
  let bestScore = 0;
  let columnMap = new Map<number, FieldKey>();

  const searchLimit = Math.min(10, stringRows.length);
  for (let i = 0; i < searchLimit; i += 1) {
    const candidate = new Map<number, FieldKey>();
    let score = 0;
    stringRows[i].forEach((cell, colIdx) => {
      const key = classifyColumnHeader(cell);
      if (key) {
        candidate.set(colIdx, key);
        score += key === 'rowNo' ? 0.5 : 1;
      }
    });
    const hasNameOrId = Array.from(candidate.values()).some((k) =>
      k === 'fullName' || k === 'givenName' || k === 'passportNumber' || k === 'visaNumber'
    );
    if (hasNameOrId && score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
      columnMap = candidate;
    }
  }

  const detectedColumns =
    headerRowIdx >= 0
      ? stringRows[headerRowIdx].filter((h) => h.length > 0)
      : ['Col 1', 'Col 2', 'Col 3'];

  const startIdx = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const entries: ScannedJamaahCandidate[] = [];

  for (let rIdx = startIdx; rIdx < stringRows.length; rIdx += 1) {
    const rawRow = rows[rIdx] ?? stringRows[rIdx];
    const strRow = stringRows[rIdx];
    if (!strRow.some((c) => c.length > 0)) continue;

    let fullName = '';
    let givenName = '';
    let surname = '';
    let passportNumber = '';
    let visaNumber = '';
    let voucherCode = '';
    let nationality = '';
    let gender: 'M' | 'F' | '' = '';
    let dateOfBirth = '';
    let passportExpiry = '';
    let roomType = '';
    let phone = '';
    let notes = '';

    if (headerRowIdx >= 0) {
      columnMap.forEach((field, colIdx) => {
        const rawCell = Array.isArray(rawRow) ? rawRow[colIdx] : strRow[colIdx];
        const cell = strRow[colIdx] || '';
        if (!cell) return;
        switch (field) {
          case 'fullName':
            fullName = cleanManifestText(cell, 160);
            break;
          case 'givenName':
            givenName = cleanManifestText(cell, 80);
            break;
          case 'surname':
            surname = cleanManifestText(cell, 80);
            break;
          case 'passportNumber':
            passportNumber = cleanManifestText(cell.toUpperCase(), 40);
            break;
          case 'visaNumber':
            visaNumber = cleanManifestText(cell.toUpperCase(), 60);
            break;
          case 'voucherCode':
            voucherCode = cleanManifestText(cell.toUpperCase(), 80);
            break;
          case 'nationality':
            nationality = cleanManifestText(cell.toUpperCase(), 60);
            break;
          case 'gender':
            gender = normalizeManifestGender(cell);
            break;
          case 'dateOfBirth':
            dateOfBirth = normalizeManifestDate(rawCell ?? cell);
            break;
          case 'passportExpiry':
            passportExpiry = normalizeManifestDate(rawCell ?? cell);
            break;
          case 'roomType':
            roomType = cleanManifestText(cell.toUpperCase(), 40);
            break;
          case 'phone':
            phone = cleanManifestText(cell, 40);
            break;
          case 'notes':
            notes = cleanManifestText(cell, 300);
            break;
          case 'rowNo':
            break;
        }
      });
    } else {
      // Headerless heuristic fallback: skip leading row number
      const cells = /^\d{1,4}$/.test(strRow[0]) ? strRow.slice(1) : strRow;
      fullName = cleanManifestText(cells[0] || '', 160);
      const second = cleanManifestText(cells[1] || '', 60).toUpperCase();
      if (ctx.docCategory === 'VISA') visaNumber = second;
      else if (ctx.docCategory === 'VOUCHER') voucherCode = second;
      else passportNumber = second;
      if (cells[2]) {
        const g = normalizeManifestGender(cells[2]);
        if (g) gender = g;
        else if (!visaNumber) visaNumber = cleanManifestText(cells[2].toUpperCase(), 60);
      }
    }

    if (!fullName && (givenName || surname)) {
      fullName = cleanManifestText([givenName, surname].filter(Boolean).join(' '), 160);
    }

    if (!fullName && passportNumber) {
      fullName = `Jamaah (${passportNumber})`;
    } else if (!fullName && visaNumber) {
      fullName = `Jamaah (${visaNumber})`;
    }

    if (!fullName || SKIP_NAME_VALUES.has(fullName.toLowerCase())) continue;

    // Derive default voucher code if filename looks like voucher/SPJ and row lacked explicit column
    if (ctx.docCategory === 'VOUCHER' && !voucherCode && ctx.fileName) {
      const m = ctx.fileName.toUpperCase().match(/(?:VCH|SPJ|VOUCHER)[-_ ]?[A-Z0-9-]{3,}/);
      if (m) voucherCode = cleanManifestText(m[0], 80);
    }

    entries.push({
      fullName,
      passportNumber,
      visaNumber,
      voucherCode,
      nationality,
      gender,
      dateOfBirth,
      passportExpiry,
      roomType,
      phone,
      notes,
      confidence: headerRowIdx >= 0 ? 96 : 80,
      sourceRow: rIdx + 1,
    });
  }

  return { detectedColumns, entries };
}

export function parseJamaahManifestFromText(
  text: string,
  ctx: { docCategory: BookingDocCategory; fileName?: string; meanConfidence?: number | null }
): { entries: ScannedJamaahCandidate[]; rawPreviewLines: string[] } {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  const rawPreviewLines = lines.slice(0, 30);
  const baseConfidence =
    typeof ctx.meanConfidence === 'number' && Number.isFinite(ctx.meanConfidence)
      ? Math.max(40, Math.min(99, Math.round(ctx.meanConfidence)))
      : 88;

  const entries: ScannedJamaahCandidate[] = [];

  // Extract document-wide Voucher / SPJ reference if present
  const docVoucherMatch = text.match(/\b(?:SPJ|VCH|VOUCHER|BOOKING\s*CODE|PNR)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-\/]{3,24})\b/i);
  const docLevelVoucher = docVoucherMatch ? cleanManifestText(docVoucherMatch[1].toUpperCase(), 80) : '';

  // 1. Passport MRZ TD3 detection (2 consecutive lines starting with P<... and passport block)
  for (let i = 0; i < lines.length; i += 1) {
    const compact1 = lines[i].replace(/\s+/g, '').toUpperCase();
    const mrz1Match = compact1.match(/^P<[A-Z]{3}([A-Z0-9<]{5,})/);
    if (mrz1Match) {
      const nameRaw = mrz1Match[1];
      const parts = nameRaw.split('<<');
      const surname = (parts[0] || '').replace(/</g, ' ').trim();
      const given = (parts.slice(1).join(' ') || '').replace(/</g, ' ').trim();
      const fullName = cleanManifestText([given, surname].filter(Boolean).join(' ') || surname, 160);

      let passportNumber = '';
      let nationality = '';
      let dateOfBirth = '';
      let gender: 'M' | 'F' | '' = '';
      let passportExpiry = '';

      const nextCompact = (lines[i + 1] || '').replace(/\s+/g, '').toUpperCase();
      const mrz2Match = nextCompact.match(
        /^([A-Z0-9]{7,9})<?[0-9<]?([A-Z]{3})(\d{6})\d?([MF<])(\d{6})/
      );
      if (mrz2Match) {
        passportNumber = cleanManifestText(mrz2Match[1].replace(/</g, ''), 40);
        nationality = cleanManifestText(mrz2Match[2], 60);
        dateOfBirth = mrzDateToIso(mrz2Match[3], 'dob');
        gender = mrz2Match[4] === 'M' || mrz2Match[4] === 'F' ? mrz2Match[4] : '';
        passportExpiry = mrzDateToIso(mrz2Match[5], 'exp');
        i += 1;
      }

      if (fullName) {
        entries.push({
          fullName,
          passportNumber,
          visaNumber: '',
          voucherCode: docLevelVoucher,
          nationality: nationality || 'IDN',
          gender,
          dateOfBirth,
          passportExpiry,
          roomType: '',
          phone: '',
          notes: 'Extracted via Passport MRZ',
          confidence: Math.min(99, baseConfidence + 5),
          sourceRow: i + 1,
        });
      }
    }
  }

  // 2. Numbered or multi-column tabular lines from manifest PDFs
  // e.g. "1. AHMAD FAUZI  E1234567  6045123456  L  12/04/1980  QUAD"
  // or "1 AHMAD FAUZI | E1234567 | 2045678912"
  const PASSPORT_TOKEN_RE = /\b([A-Z]{1,2}\d{6,8})\b/;
  const VISA_TOKEN_RE = /\b((?:60|20|70)\d{7,10})\b/;
  const DATE_TOKEN_RE = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}\s+(?:JAN|FEB|MAR|APR|MEI|MAY|JUN|JUL|AGU|AUG|SEP|OKT|OCT|NOV|DES|DEC)\s+\d{2,4})\b/gi;
  const ROOM_TOKEN_RE = /\b(QUAD|TRIPLE|DOUBLE|TWIN|SINGLE|SUITE)\b/i;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (/^P<[A-Z]{3}/i.test(line)) continue;
    // Skip obvious header lines
    if (/(?:nama\s+jamaah|passport\s+no|no\.?\s*paspor|manifest\s+data|daftar\s+jamaah)/i.test(line)) {
      continue;
    }

    const numbered = line.match(/^(\d{1,3})[.)\s\-|]+(.+)$/);
    const hasDelimitedCols = line.includes('|') || line.includes('\t') || /\s{2,}/.test(line);
    if (!numbered && !hasDelimitedCols) continue;

    const payload = (numbered ? numbered[2] : line).trim();
    const pMatch = payload.match(PASSPORT_TOKEN_RE);
    const vMatch = payload.match(VISA_TOKEN_RE);
    const rMatch = payload.match(ROOM_TOKEN_RE);
    const dateMatches = Array.from(payload.matchAll(DATE_TOKEN_RE)).map((m) => normalizeManifestDate(m[1]));

    // Require at least one concrete travel identifier (passport/visa) OR numbered row with clean alphabetic name
    if (!pMatch && !vMatch && !numbered) continue;

    let nameCandidate = payload
      .replace(PASSPORT_TOKEN_RE, ' ')
      .replace(VISA_TOKEN_RE, ' ')
      .replace(DATE_TOKEN_RE, ' ')
      .replace(ROOM_TOKEN_RE, ' ')
      .replace(/\b(?:L|P|M|F|MR|MRS|MS|IDN|INDONESIA|INDONESIAN)\b/gi, ' ')
      .replace(/[|]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    nameCandidate = cleanManifestText(nameCandidate.replace(/^[\d.\-:;,\s]+|[\d.\-:;,\s]+$/g, ''), 160);
    if (!nameCandidate || nameCandidate.length < 3 || !/[A-Za-z]{2,}/.test(nameCandidate)) continue;
    if (SKIP_NAME_VALUES.has(nameCandidate.toLowerCase())) continue;

    let gender: 'M' | 'F' | '' = '';
    if (/\b(?:MRS|MS|MISS|NY|P|F|FEMALE|PEREMPUAN)\b/i.test(payload)) gender = 'F';
    else if (/\b(?:MR|TN|L|M|MALE|LAKI)\b/i.test(payload)) gender = 'M';

    entries.push({
      fullName: nameCandidate,
      passportNumber: pMatch ? pMatch[1].toUpperCase() : '',
      visaNumber: vMatch ? vMatch[1].toUpperCase() : '',
      voucherCode: docLevelVoucher,
      nationality: /\b(?:IDN|INDONESIA|WNI)\b/i.test(payload) ? 'IDN' : '',
      gender,
      dateOfBirth: dateMatches[0] || '',
      passportExpiry: dateMatches[1] || '',
      roomType: rMatch ? rMatch[1].toUpperCase() : '',
      phone: '',
      notes: numbered ? `Row #${numbered[1]}` : '',
      confidence: pMatch || vMatch ? baseConfidence : Math.max(60, baseConfidence - 12),
      sourceRow: idx + 1,
    });
  }

  // 3. Single-document Key:Value extraction (scanned single Passport / Saudia E-Visa / Voucher / SPJ PDF)
  if (entries.length === 0) {
    const extractLabeled = (re: RegExp): string => {
      for (const l of lines) {
        const m = l.match(re);
        if (m && m[1]) return cleanManifestText(m[1], 160);
      }
      return '';
    };

    let fullName =
      extractLabeled(/(?:full\s*name|nama\s*lengkap|nama\s*jamaah|name|pax\s*name)\s*[:\-]\s*(.+)/i) ||
      [
        extractLabeled(/(?:given\s*names?|first\s*name)\s*[:\-]\s*(.+)/i),
        extractLabeled(/(?:surname|last\s*name)\s*[:\-]\s*(.+)/i),
      ]
        .filter(Boolean)
        .join(' ');

    const passportNumber =
      extractLabeled(/(?:passport\s*(?:no|number)?|no\.?\s*paspor)\s*[:#\-]?\s*([A-Z0-9]{6,15})/i).toUpperCase() ||
      (text.match(PASSPORT_TOKEN_RE)?.[1]?.toUpperCase() || '');

    const visaNumber =
      extractLabeled(/(?:visa\s*(?:no|number)|no\.?\s*visa|mofa\s*(?:no|number)|enjaz)\s*[:#\-]?\s*([A-Z0-9]{6,20})/i).toUpperCase() ||
      (text.match(VISA_TOKEN_RE)?.[1]?.toUpperCase() || '');

    const voucherCode =
      extractLabeled(/(?:voucher|spj|booking\s*(?:code|ref)|confirmation\s*(?:no|number))\s*[:#\-]?\s*([A-Z0-9\-\/]{4,30})/i).toUpperCase() ||
      docLevelVoucher;

    const nationality = extractLabeled(/(?:nationality|kewarganegaraan|country)\s*[:\-]\s*([A-Za-z ]{2,40})/i).toUpperCase();
    const dobRaw = extractLabeled(/(?:date\s*of\s*birth|tgl\.?\s*lahir|tanggal\s*lahir|dob)\s*[:\-]\s*(.+)/i);
    const expRaw = extractLabeled(/(?:date\s*of\s*expiry|expiry\s*date|berlaku\s*s\/d|tgl\.?\s*expired)\s*[:\-]\s*(.+)/i);
    const genderRaw = extractLabeled(/(?:sex|gender|jenis\s*kelamin)\s*[:\-]\s*([A-Za-z\/\- ]{1,20})/i);
    const roomType = extractLabeled(/(?:room\s*type|tipe\s*kamar|kamar)\s*[:\-]\s*([A-Za-z0-9 ]{2,30})/i).toUpperCase();
    const phone = extractLabeled(/(?:phone|telp|hp|mobile|whatsapp)\s*[:\-]\s*([+0-9\- ]{6,25})/i);

    fullName = cleanManifestText(fullName, 160);
    if (!fullName && (passportNumber || visaNumber || voucherCode)) {
      fullName = passportNumber
        ? `Jamaah (${passportNumber})`
        : visaNumber
        ? `Jamaah (${visaNumber})`
        : `Jamaah (${voucherCode})`;
    }

    if (fullName || passportNumber || visaNumber || voucherCode) {
      entries.push({
        fullName: fullName || cleanManifestText(ctx.fileName || 'Jamaah Dokumen Scan', 160),
        passportNumber,
        visaNumber,
        voucherCode,
        nationality,
        gender: normalizeManifestGender(genderRaw),
        dateOfBirth: normalizeManifestDate(dobRaw),
        passportExpiry: normalizeManifestDate(expRaw),
        roomType,
        phone,
        notes: ctx.docCategory ? `Scan ${ctx.docCategory}` : 'OCR Scan',
        confidence: baseConfidence,
        sourceRow: 1,
      });
    }
  }

  // Deduplicate by passportNumber or normalized fullName
  const deduped: ScannedJamaahCandidate[] = [];
  const seenKey = new Set<string>();
  for (const item of entries) {
    const key =
      (item.passportNumber && `P:${item.passportNumber.toUpperCase()}`) ||
      (item.visaNumber && `V:${item.visaNumber.toUpperCase()}`) ||
      `N:${item.fullName.toUpperCase()}`;
    if (seenKey.has(key)) {
      // Merge missing fields into existing record
      const existing = deduped.find(
        (d) =>
          (item.passportNumber && d.passportNumber.toUpperCase() === item.passportNumber.toUpperCase()) ||
          (item.visaNumber && d.visaNumber.toUpperCase() === item.visaNumber.toUpperCase()) ||
          d.fullName.toUpperCase() === item.fullName.toUpperCase()
      );
      if (existing) {
        if (!existing.passportNumber && item.passportNumber) existing.passportNumber = item.passportNumber;
        if (!existing.visaNumber && item.visaNumber) existing.visaNumber = item.visaNumber;
        if (!existing.voucherCode && item.voucherCode) existing.voucherCode = item.voucherCode;
        if (!existing.dateOfBirth && item.dateOfBirth) existing.dateOfBirth = item.dateOfBirth;
        if (!existing.passportExpiry && item.passportExpiry) existing.passportExpiry = item.passportExpiry;
        if (!existing.gender && item.gender) existing.gender = item.gender;
        if (!existing.nationality && item.nationality) existing.nationality = item.nationality;
      }
      continue;
    }
    seenKey.add(key);
    deduped.push(item);
  }

  return { entries: deduped, rawPreviewLines };
}

async function fileToBase64Client(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function scanMasterFileForManifest(
  file: File,
  docCategory: BookingDocCategory
): Promise<ManifestScanResult> {
  const dataBase64 = await fileToBase64Client(file);
  const res = await apiFetch('/api/storage/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      docCategory,
      dataBase64,
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof payload?.error === 'string' && payload.error
        ? payload.error
        : 'Gagal memindai dokumen master.'
    );
  }
  return payload as ManifestScanResult;
}

