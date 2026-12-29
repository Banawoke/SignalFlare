import { type AlertField, type NormalizedAlert, normalizeSeverity } from '../types.ts';

export function parseAnsiblePayload(raw: unknown): NormalizedAlert {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Ansible payload: expected JSON object');
  }
  const data = raw as Record<string, unknown>;
  const hostname = String(data.hostname ?? data.host ?? 'unknown').trim() || 'unknown';
  const targetHost = typeof data.target_host === 'string' ? data.target_host.trim() : '';
  const summary = typeof data.summary === 'string' ? data.summary.trim() : '';
  const task = typeof data.task === 'string' ? data.task.trim() : '';
  const error = typeof data.error === 'string' ? data.error.trim() : '';
  const logExcerpt = typeof data.log_excerpt === 'string' ? data.log_excerpt.trim() : '';

  const failedPlaybooks = Array.isArray(data.failed_playbooks)
    ? data.failed_playbooks.map((p) => String(p).trim()).filter(Boolean)
    : [];

  const titleDetail =
    failedPlaybooks.length > 0
      ? failedPlaybooks.join(', ')
      : task || summary || 'Execution failure';

  const parts: string[] = [];
  if (summary) parts.push(`**Summary:** ${summary}`);
  if (task) parts.push(`**Task:** ${task}`);
  if (error) parts.push(`**Error:**\n${error}`);
  if (failedPlaybooks.length > 0) {
    parts.push(`**Failed playbooks:**\n${failedPlaybooks.map((p) => `- ${p}`).join('\n')}`);
  }
  if (logExcerpt) {
    parts.push(`**Log excerpt:**\n\`\`\`\n${logExcerpt}\n\`\`\``);
  }

  const fields: AlertField[] = [{ name: 'Host', value: hostname, inline: true }];
  if (targetHost) {
    fields.push({ name: 'Target', value: targetHost, inline: true });
  }
  if (failedPlaybooks.length > 0) {
    fields.push({ name: 'Failed Playbooks', value: String(failedPlaybooks.length), inline: true });
  }

  return {
    source: 'ansible',
    title: `[Ansible] ${hostname} - ${titleDetail}`,
    message: parts.join('\n\n') || `Ansible execution failed on ${hostname}`,
    severity: normalizeSeverity(data.severity, 'error'),
    timestamp: typeof data.timestamp === 'string' && data.timestamp ? data.timestamp : new Date().toISOString(),
    hostname,
    fields,
    url: typeof data.url === 'string' && data.url.trim() ? data.url.trim() : undefined,
  };
}
