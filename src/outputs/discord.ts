import { type Env, type NormalizedAlert, type Severity, truncate } from '../types.ts';

const SEVERITY_COLORS: Record<Severity, number> = {
  emergency: 0xe74c3c,
  alert: 0xe74c3c,
  critical: 0xe74c3c,
  error: 0xe67e22,
  warning: 0xf39c12,
  notice: 0x3498db,
  info: 0x95a5a6,
  debug: 0x95a5a6,
};

const RESOLVED_COLOR = 0x2ecc71;
const MAX_TITLE = 256;
const MAX_DESCRIPTION = 4096;
const MAX_FIELD_NAME = 256;
const MAX_FIELD_VALUE = 1024;
const MAX_FIELDS = 10;
const MAX_EMBED_TOTAL = 5800;

export function resolveDiscordWebhook(env: Env): string | null {
  const raw = (env.DISCORD_WEBHOOK_URL || env.DISCORD_WEBHOOK || '').trim();
  if (!raw) return null;
  if (raw.startsWith('https://') || raw.startsWith('http://')) {
    return raw;
  }
  return `https://discord.com/api/webhooks/${raw.replace(/^\/+/, '')}`;
}

export function buildDiscordPayload(alert: NormalizedAlert, instanceName?: string): Record<string, unknown> {
  const title = truncate(alert.title.trim() || 'Alert', MAX_TITLE);
  let remaining = MAX_EMBED_TOTAL - title.length;

  const description = truncate(alert.message.trim() || title, Math.min(MAX_DESCRIPTION, Math.max(remaining, 0)));
  remaining -= description.length;

  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  for (const field of (alert.fields ?? []).slice(0, MAX_FIELDS)) {
    const name = truncate(field.name.trim(), MAX_FIELD_NAME);
    const value = truncate(field.value.trim(), MAX_FIELD_VALUE);
    if (!name || !value) continue;
    if (name.length + value.length > remaining) break;
    remaining -= name.length + value.length;
    fields.push({ name, value, inline: field.inline });
  }

  const footerParts = [`SignalFlare • ${alert.source}`];
  if (instanceName) footerParts.push(instanceName);
  const footerText = truncate(footerParts.join(' • '), 256);

  const embed: Record<string, unknown> = {
    title,
    description,
    color: alert.resolved ? RESOLVED_COLOR : SEVERITY_COLORS[alert.severity],
    timestamp: alert.timestamp,
    footer: { text: footerText },
  };

  if (fields.length > 0) embed.fields = fields;
  if (alert.url) embed.url = alert.url;

  return { embeds: [embed] };
}

export async function sendDiscord(alert: NormalizedAlert, env: Env): Promise<void> {
  const webhookUrl = resolveDiscordWebhook(env);
  if (!webhookUrl) throw new Error('Discord webhook is not configured');

  const payload = buildDiscordPayload(alert, env.INSTANCE_NAME);
  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'SignalFlare/1.0' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Discord HTTP ${resp.status}: ${truncate(text, 200)}`);
  }
}
