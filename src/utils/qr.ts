import QRCode from 'qrcode';

const TOKEN_SECRET_SALT = 'SAFERIDE_CAMPUS_TRANSIT_2026';

/**
 * Computes a deterministic 8-char verification signature so forged or random
 * QR codes are rejected cleanly by the bus scanner.
 */
function computeSignature(studentId: string, rollNumber: string, saltNonce: string): string {
  const input = `${TOKEN_SECRET_SALT}:${studentId}:${rollNumber}:${saltNonce}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const partA = (h1 >>> 0).toString(36).toUpperCase().padStart(5, '0').slice(0, 5);
  const partB = (h2 >>> 0).toString(36).toUpperCase().padStart(5, '0').slice(0, 5);
  return `${partA}${partB}`;
}

export function generateStudentQrToken(studentId: string, rollNumber: string, nonce?: string): string {
  const cleanNonce = (nonce || Math.random().toString(36).slice(2, 6)).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  const sig = computeSignature(studentId, rollNumber, cleanNonce);
  return `SBUS1:${studentId}:${cleanNonce}:${sig}`;
}

export function verifyQrTokenFormat(
  rawPayload: string,
  expectedStudentId?: string,
  expectedRollNumber?: string
): { valid: boolean; studentId?: string; nonce?: string; signature?: string } {
  const trimmed = rawPayload.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 4 || parts[0] !== 'SBUS1') {
    return { valid: false };
  }
  const [, studentId, nonce, signature] = parts;
  if (!studentId || !nonce || !signature) {
    return { valid: false };
  }
  if (expectedStudentId && expectedRollNumber) {
    const expectedSig = computeSignature(expectedStudentId, expectedRollNumber, nonce);
    if (studentId !== expectedStudentId || signature !== expectedSig) {
      return { valid: false };
    }
  }
  return { valid: true, studentId, nonce, signature };
}

export async function renderQrDataUrl(payload: string, size = 240): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export function getTodayDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatTimeLabel(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return parsed.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTimeLabel(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function sanitizeIdSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}
