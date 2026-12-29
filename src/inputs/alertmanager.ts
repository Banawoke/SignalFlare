import { type AlertField, type NormalizedAlert, normalizeSeverity } from '../types.ts';

interface AlertmanagerAlert {
  status?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  startsAt?: string;
  endsAt?: string;
  generatorURL?: string;
}

interface AlertmanagerPayload {
  status?: string;
  alerts?: AlertmanagerAlert[];
  commonLabels?: Record<string, string>;
  commonAnnotations?: Record<string, string>;
  externalURL?: string;
}

export function parseAlertmanagerPayload(raw: unknown): NormalizedAlert[] {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid Alertmanager payload: expected JSON object');
  }
  const payload = raw as AlertmanagerPayload;
  if (!Array.isArray(payload.alerts) || payload.alerts.length === 0) {
    throw new Error('Invalid Alertmanager payload: alerts array is empty or missing');
  }

  return payload.alerts.map((alert) => {
    const labels = { ...(payload.commonLabels ?? {}), ...(alert.labels ?? {}) };
    const annotations = { ...(payload.commonAnnotations ?? {}), ...(alert.annotations ?? {}) };
    const status = String(alert.status ?? payload.status ?? 'firing').toLowerCase();
    const resolved = status === 'resolved';
    const alertName = labels.alertname || 'Alertmanager Alert';
    const hostname = labels.instance || labels.host || labels.nodename;
    const summary = annotations.summary || annotations.message || '';
    const description = annotations.description || summary || alertName;

    const severity = resolved ? 'info' : normalizeSeverity(labels.severity, 'warning');

    const fields: AlertField[] = [{ name: 'Status', value: status.toUpperCase(), inline: true }];
    if (labels.severity) {
      fields.push({ name: 'Severity', value: labels.severity, inline: true });
    }
    if (hostname) {
      fields.push({ name: 'Instance', value: hostname, inline: true });
    }
    if (labels.job) {
      fields.push({ name: 'Job', value: labels.job, inline: true });
    }

    return {
      source: 'alertmanager',
      title: resolved ? `[Resolved] ${alertName}` : `[Alertmanager] ${alertName}`,
      message: summary && summary !== description ? `${summary}\n${description}` : description,
      severity,
      timestamp: (resolved ? alert.endsAt : alert.startsAt) || new Date().toISOString(),
      hostname,
      fields,
      url: alert.generatorURL || payload.externalURL,
      resolved,
    };
  });
}
