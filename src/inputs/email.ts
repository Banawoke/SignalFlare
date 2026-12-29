import { type AlertField, type NormalizedAlert } from '../types.ts';

function splitHeadersAndBody(raw: string): { headers: Map<string, string>; body: string } {
  const sepIndex = raw.search(/\r?\n\r?\n/);
  if (sepIndex === -1) {
    return { headers: new Map(), body: raw };
  }
  const rawHeaders = raw.slice(0, sepIndex);
  const sepLen = raw.slice(sepIndex).startsWith('\r\n\r\n') ? 4 : 2;
  const body = raw.slice(sepIndex + sepLen);

  // Unfold RFC 5322 continuation lines before splitting header name/value.
  const unfolded = rawHeaders.replace(/\r?\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key) headers.set(key, val);
  }
  return { headers, body };
}

function decodeQuotedPrintable(input: string): string {
  const unwrapped = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unwrapped.length; i++) {
    if (unwrapped[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unwrapped.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unwrapped.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unwrapped.charCodeAt(i));
    }
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
}

function decodeBase64(input: string): string {
  const cleaned = input.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function decodeEncodedWords(value: string): string {
  return value.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, _charset: string, enc: string, text: string) => {
    try {
      if (enc.toUpperCase() === 'B') return decodeBase64(text);
      return decodeQuotedPrintable(text.replace(/_/g, ' '));
    } catch {
      return text;
    }
  });
}

function decodeBodyByEncoding(body: string, encoding: string): string {
  const norm = encoding.trim().toLowerCase();
  try {
    if (norm === 'base64') return decodeBase64(body);
    if (norm === 'quoted-printable') return decodeQuotedPrintable(body);
  } catch {
    return body;
  }
  return body;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractTextFromMime(headers: Map<string, string>, body: string): string {
  const contentType = headers.get('content-type') || 'text/plain';
  const encoding = headers.get('content-transfer-encoding') || '';

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (contentType.toLowerCase().includes('multipart/') && boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const parts = body.split(`--${boundary}`);
    let htmlFallback = '';

    for (const part of parts.slice(1)) {
      if (part.trimStart().startsWith('--')) break;
      const trimmed = part.replace(/^\r?\n/, '');
      const parsed = splitHeadersAndBody(trimmed);
      const partType = (parsed.headers.get('content-type') || 'text/plain').toLowerCase();

      if (partType.includes('multipart/')) {
        const nested = extractTextFromMime(parsed.headers, parsed.body);
        if (nested) return nested;
      } else if (partType.includes('text/plain')) {
        return decodeBodyByEncoding(parsed.body, parsed.headers.get('content-transfer-encoding') || '').trim();
      } else if (partType.includes('text/html') && !htmlFallback) {
        htmlFallback = stripHtml(
          decodeBodyByEncoding(parsed.body, parsed.headers.get('content-transfer-encoding') || ''),
        );
      }
    }
    return htmlFallback;
  }

  const decoded = decodeBodyByEncoding(body, encoding);
  return contentType.toLowerCase().includes('text/html') ? stripHtml(decoded) : decoded.trim();
}

export function parseRawEmail(
  rawEmail: string,
  meta?: { from?: string; to?: string },
): NormalizedAlert {
  const { headers, body } = splitHeadersAndBody(rawEmail);
  const subject = decodeEncodedWords(headers.get('subject') || 'Email Notification').trim();
  const from = decodeEncodedWords(headers.get('from') || meta?.from || 'unknown').trim();
  const to = decodeEncodedWords(headers.get('to') || meta?.to || '').trim();
  const dateHeader = headers.get('date');
  const text = extractTextFromMime(headers, body) || subject;

  let timestamp = new Date().toISOString();
  if (dateHeader) {
    const parsedDate = Date.parse(dateHeader);
    if (!Number.isNaN(parsedDate)) {
      timestamp = new Date(parsedDate).toISOString();
    }
  }

  const fields: AlertField[] = [{ name: 'From', value: from, inline: true }];
  if (to) fields.push({ name: 'To', value: to, inline: true });

  return {
    source: 'email',
    title: subject,
    message: text,
    severity: 'notice',
    timestamp,
    fields,
  };
}
