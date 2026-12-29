import { type AlertField, type NormalizedAlert, normalizeSeverity } from '../types.ts';

interface FalcoPayload {
  rule?: string;
  priority?: string;
  output?: string;
  time?: string;
  hostname?: string;
  source?: string;
  tags?: unknown;
  output_fields?: Record<string, unknown>;
}

function pickField(fields: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = fields[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return undefined;
}

export function parseFalcoPayload(raw: unknown): NormalizedAlert {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Falco payload: expected JSON object');
  }
  const data = raw as FalcoPayload;
  const severity = normalizeSeverity(data.priority, 'notice');
  const rule = (data.rule || 'Falco Event').trim();
  const output = (data.output || '').trim();
  const outputFields =
    data.output_fields && typeof data.output_fields === 'object' ? data.output_fields : {};

  const fields: AlertField[] = [{ name: 'Priority', value: severity.toUpperCase(), inline: true }];
  if (data.hostname) {
    fields.push({ name: 'Hostname', value: String(data.hostname).trim(), inline: true });
  }
  if (data.source) {
    fields.push({ name: 'Source', value: String(data.source).trim(), inline: true });
  }

  const container = pickField(outputFields, ['container.name', 'k8s.pod.name']);
  if (container && container !== '<NA>') {
    fields.push({ name: 'Container', value: container, inline: true });
  }

  const user = pickField(outputFields, ['user.name', 'user.uid']);
  if (user && user !== '<NA>') {
    fields.push({ name: 'User', value: user, inline: true });
  }

  const command = pickField(outputFields, ['proc.cmdline', 'proc.name']);
  if (command && command !== '<NA>') {
    fields.push({ name: 'Command', value: command, inline: false });
  }

  const tags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean)
    : undefined;

  return {
    source: 'falco',
    title: `[Falco] ${rule}`,
    message: output || rule,
    severity,
    timestamp: data.time || new Date().toISOString(),
    hostname: data.hostname ? String(data.hostname).trim() : undefined,
    fields,
    tags,
  };
}
