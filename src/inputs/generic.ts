import { type AlertField, type NormalizedAlert, normalizeSeverity } from '../types.ts';

function normalizeFields(raw: unknown): AlertField[] | undefined {
  if (Array.isArray(raw)) {
    const out: AlertField[] = [];
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const name = String(obj.name ?? obj.key ?? '').trim();
        const value = String(obj.value ?? '').trim();
        if (name && value) {
          out.push({ name, value, inline: Boolean(obj.inline) });
        }
      }
    }
    return out.length > 0 ? out : undefined;
  }

  if (raw && typeof raw === 'object') {
    const out: AlertField[] = [];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        out.push({ name: k.trim(), value: String(v).trim(), inline: true });
      }
    }
    return out.length > 0 ? out : undefined;
  }

  return undefined;
}

export function parseGenericText(text: string): NormalizedAlert {
  const cleaned = text.trim();
  const lines = cleaned.split(/\r?\n/);
  const title = (lines[0] || 'Alert').trim();
  const message = lines.slice(1).join('\n').trim() || title;

  return {
    source: 'generic',
    title,
    message,
    severity: 'notice',
    timestamp: new Date().toISOString(),
  };
}

export function parseGenericPayload(raw: unknown): NormalizedAlert {
  if (typeof raw === 'string') {
    return parseGenericText(raw);
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid generic alert payload: expected JSON object or text');
  }

  const data = raw as Record<string, unknown>;
  const source = String(data.source ?? 'generic').trim() || 'generic';
  const title = String(data.title ?? data.subject ?? `Alert from ${source}`).trim();
  const message = String(data.message ?? data.body ?? data.description ?? title).trim();
  const resolved =
    data.resolved === true || String(data.status ?? '').toLowerCase() === 'resolved';
  const severity = resolved
    ? 'info'
    : normalizeSeverity(data.severity ?? data.level ?? data.priority, 'notice');

  const tags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean)
    : undefined;

  return {
    source,
    title,
    message,
    severity,
    timestamp: typeof data.timestamp === 'string' && data.timestamp ? data.timestamp : new Date().toISOString(),
    hostname: typeof data.hostname === 'string' && data.hostname.trim() ? data.hostname.trim() : undefined,
    fields: normalizeFields(data.fields),
    tags,
    url: typeof data.url === 'string' && data.url.trim() ? data.url.trim() : undefined,
    resolved,
  };
}
