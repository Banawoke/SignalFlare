export type Severity =
  | 'emergency'
  | 'alert'
  | 'critical'
  | 'error'
  | 'warning'
  | 'notice'
  | 'info'
  | 'debug';

// Lower rank means higher urgency (RFC 5424 ordering).
export const SEVERITY_RANK: Record<Severity, number> = {
  emergency: 0,
  alert: 1,
  critical: 2,
  error: 3,
  warning: 4,
  notice: 5,
  info: 6,
  debug: 7,
};

const SEVERITY_ALIASES: Record<string, Severity> = {
  emerg: 'emergency',
  emergency: 'emergency',
  fatal: 'emergency',
  panic: 'emergency',
  alert: 'alert',
  crit: 'critical',
  critical: 'critical',
  high: 'critical',
  err: 'error',
  error: 'error',
  fail: 'error',
  failed: 'error',
  failure: 'error',
  warn: 'warning',
  warning: 'warning',
  medium: 'warning',
  notice: 'notice',
  info: 'info',
  informational: 'info',
  low: 'info',
  ok: 'info',
  up: 'info',
  resolved: 'info',
  debug: 'debug',
  trace: 'debug',
};

export function normalizeSeverity(value: unknown, fallback: Severity = 'notice'): Severity {
  if (typeof value !== 'string') return fallback;
  const key = value.trim().toLowerCase();
  return SEVERITY_ALIASES[key] ?? fallback;
}

export function meetsMinPriority(severity: Severity, minPriority: Severity): boolean {
  return SEVERITY_RANK[severity] <= SEVERITY_RANK[minPriority];
}

export interface AlertField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface NormalizedAlert {
  source: string;
  title: string;
  message: string;
  severity: Severity;
  timestamp: string;
  hostname?: string;
  fields?: AlertField[];
  tags?: string[];
  url?: string;
  resolved?: boolean;
}

export interface Env {
  AUTH_TOKEN?: string;
  FALCO_TOKEN?: string;
  MIN_PRIORITY?: string;
  INSTANCE_NAME?: string;

  DISCORD_WEBHOOK?: string;
  DISCORD_WEBHOOK_URL?: string;
  SLACK_WEBHOOK_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  NTFY_URL?: string;
  NTFY_TOKEN?: string;
  GENERIC_WEBHOOK_URL?: string;
  GENERIC_WEBHOOK_TOKEN?: string;
}

export function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 3) return text.slice(0, maxLen);
  return `${text.slice(0, maxLen - 3)}...`;
}
