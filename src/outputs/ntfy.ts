import { type Env, type NormalizedAlert, type Severity, truncate } from '../types.ts';

const NTFY_PRIORITY: Record<Severity, string> = {
  emergency: '5',
  alert: '5',
  critical: '5',
  error: '4',
  warning: '3',
  notice: '3',
  info: '2',
  debug: '1',
};

export async function sendNtfy(alert: NormalizedAlert, env: Env): Promise<void> {
  const url = env.NTFY_URL?.trim();
  if (!url) throw new Error('ntfy URL is not configured');

  const headers: Record<string, string> = {
    Title: truncate(alert.title.replace(/[\r\n]+/g, ' '), 200),
    Priority: alert.resolved ? '2' : NTFY_PRIORITY[alert.severity],
    Tags: [alert.source, alert.severity, ...(alert.tags ?? [])].slice(0, 5).join(','),
  };

  if (env.NTFY_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${env.NTFY_TOKEN.trim()}`;
  }
  if (alert.url) {
    headers.Click = alert.url;
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: truncate(alert.message, 4000),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`ntfy HTTP ${resp.status}: ${truncate(text, 200)}`);
  }
}
