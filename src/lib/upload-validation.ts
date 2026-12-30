const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const RIFF_MAGIC = Buffer.from([0x52, 0x49, 0x46, 0x46]); // RIFF
const WEBP_MAGIC = Buffer.from([0x57, 0x45, 0x42, 0x50]); // WEBP
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK.. (XLSX)
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // Legacy XLS

function startsWith(buf: Buffer, prefix: Buffer, offset = 0): boolean {
  if (buf.length < offset + prefix.length) return false;
  return buf.subarray(offset, offset + prefix.length).equals(prefix);
}

/**
 * Verifies the actual binary header (magic bytes) matches the declared MIME type
 * so spoofed extensions or Content-Types cannot smuggle HTML/SVG/active payloads.
 */
export function matchesMimeMagicBytes(bytes: Buffer, mimeType: string): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  if (!bytes || bytes.length === 0) return false;

  switch (mime) {
    case 'application/pdf':
      return startsWith(bytes, PDF_MAGIC);
    case 'image/png':
      return startsWith(bytes, PNG_MAGIC);
    case 'image/jpeg':
    case 'image/jpg':
      return startsWith(bytes, JPEG_MAGIC);
    case 'image/webp':
      return startsWith(bytes, RIFF_MAGIC, 0) && startsWith(bytes, WEBP_MAGIC, 8);
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return startsWith(bytes, ZIP_MAGIC);
    case 'application/vnd.ms-excel': {
      if (startsWith(bytes, OLE2_MAGIC) || startsWith(bytes, ZIP_MAGIC)) return true;
      const head = bytes.subarray(0, 512).toString('utf8').trimStart();
      // SpreadsheetML XML export or plain CSV-disguised XLS; reject HTML/SVG scripts
      if (/^<!doctype\s+html|^<html\b|^<svg\b|^<script\b/i.test(head)) return false;
      return head.startsWith('<?xml') || head.includes('<Workbook') || !bytes.includes(0);
    }
    case 'text/csv':
    case 'text/plain': {
      const head = bytes.subarray(0, 512).toString('utf8').trimStart();
      if (/^<!doctype\s+html|^<html\b|^<svg\b|^<script\b/i.test(head)) return false;
      return !bytes.subarray(0, Math.min(bytes.length, 4096)).includes(0);
    }
    default:
      return false;
  }
}

export function isAllowedBinaryImageOrPdf(bytes: Buffer, mimeType: string): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  if (
    mime !== 'application/pdf' &&
    mime !== 'image/png' &&
    mime !== 'image/jpeg' &&
    mime !== 'image/webp'
  ) {
    return false;
  }
  return matchesMimeMagicBytes(bytes, mime);
}
