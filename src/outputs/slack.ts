import { type Env, type NormalizedAlert, truncate } from '../types.ts';

export async function sendSlack(alert: NormalizedAlert, env: Env): Promise<void> {
  const webhookUrl = env.SLACK_WEBHOOK_URL?.trim();
  if (!webhookUrl) throw new Error('Slack webhook is not configured');

  const color = alert.resolved
    ? '#2ECC71'
    : alert.severity === 'emergency' || alert.severity === 'alert' || alert.severity === 'critical'
      ? '#E74C3C'
      : alert.severity === 'error'
        ? '#E67E22'
        : alert.severity === 'warning'
          ? '#F39C12'
          : '#3498DB';

  const fields = (alert.fields ?? []).slice(0, 10).map((f) => ({
    title: truncate(f.name, 100),
    value: truncate(f.value, 500),
    short: Boolean(f.inline),
  }));

  const payload = {
    attachments: [
      {
        color,
        title: truncate(alert.title, 256),
        title_link: alert.url,
        text: truncate(alert.message, 3000),
        fields,
        footer: `SignalFlare • ${alert.source}`,
        ts: Math.floor(Date.parse(alert.timestamp) / 1000) || undefined,
      },
    ],
  };

  const resp = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Slack HTTP ${resp.status}: ${truncate(text, 200)}`);
  }
}
