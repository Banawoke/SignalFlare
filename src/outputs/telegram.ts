import { type Env, type NormalizedAlert, truncate } from '../types.ts';

export async function sendTelegram(alert: NormalizedAlert, env: Env): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) throw new Error('Telegram bot token or chat ID is not configured');

  const lines = [
    `${alert.title}`,
    `Severity: ${alert.severity.toUpperCase()} | Source: ${alert.source}`,
    '',
    alert.message,
  ];
  if (alert.fields?.length) {
    lines.push('');
    for (const f of alert.fields.slice(0, 10)) {
      lines.push(`${f.name}: ${f.value}`);
    }
  }
  if (alert.url) {
    lines.push('', alert.url);
  }

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: truncate(lines.join('\n'), 4000),
      disable_web_page_preview: true,
    }),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Telegram HTTP ${resp.status}: ${truncate(text, 200)}`);
  }
}
