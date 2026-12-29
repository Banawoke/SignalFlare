import { type Env, type NormalizedAlert } from '../types.ts';
import { resolveDiscordWebhook, sendDiscord } from './discord.ts';
import { sendNtfy } from './ntfy.ts';
import { sendSlack } from './slack.ts';
import { sendTelegram } from './telegram.ts';
import { sendGenericWebhook } from './webhook.ts';

interface OutputConnector {
  name: string;
  enabled: (env: Env) => boolean;
  send: (alert: NormalizedAlert, env: Env) => Promise<void>;
}

const CONNECTORS: OutputConnector[] = [
  { name: 'discord', enabled: (env) => Boolean(resolveDiscordWebhook(env)), send: sendDiscord },
  { name: 'slack', enabled: (env) => Boolean(env.SLACK_WEBHOOK_URL?.trim()), send: sendSlack },
  {
    name: 'telegram',
    enabled: (env) => Boolean(env.TELEGRAM_BOT_TOKEN?.trim() && env.TELEGRAM_CHAT_ID?.trim()),
    send: sendTelegram,
  },
  { name: 'ntfy', enabled: (env) => Boolean(env.NTFY_URL?.trim()), send: sendNtfy },
  { name: 'webhook', enabled: (env) => Boolean(env.GENERIC_WEBHOOK_URL?.trim()), send: sendGenericWebhook },
];

export function listEnabledOutputs(env: Env): string[] {
  return CONNECTORS.filter((c) => c.enabled(env)).map((c) => c.name);
}

export interface DispatchResult {
  delivered: string[];
  failed: Array<{ output: string; error: string }>;
}

export async function dispatchAlert(alert: NormalizedAlert, env: Env): Promise<DispatchResult> {
  const active = CONNECTORS.filter((c) => c.enabled(env));
  const results = await Promise.allSettled(active.map((c) => c.send(alert, env)));

  const delivered: string[] = [];
  const failed: Array<{ output: string; error: string }> = [];

  results.forEach((res, idx) => {
    const name = active[idx].name;
    if (res.status === 'fulfilled') {
      delivered.push(name);
    } else {
      failed.push({
        output: name,
        error: res.reason instanceof Error ? res.reason.message : String(res.reason),
      });
    }
  });

  return { delivered, failed };
}
