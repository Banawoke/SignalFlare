import { type Env, type NormalizedAlert, truncate } from '../types.ts';

export async function sendGenericWebhook(alert: NormalizedAlert, env: Env): Promise<void> {
  const url = env.GENERIC_WEBHOOK_URL?.trim();
  if (!url) throw new Error('Generic webhook URL is not configured');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'SignalFlare/1.0',
  };
  if (env.GENERIC_WEBHOOK_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${env.GENERIC_WEBHOOK_TOKEN.trim()}`;
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(alert),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Webhook HTTP ${resp.status}: ${truncate(text, 200)}`);
  }
}
