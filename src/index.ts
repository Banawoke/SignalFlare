import { authorizeRequest } from './auth.ts';
import { parseAlertmanagerPayload } from './inputs/alertmanager.ts';
import { parseAnsiblePayload } from './inputs/ansible.ts';
import { parseRawEmail } from './inputs/email.ts';
import { parseFalcoPayload } from './inputs/falco.ts';
import { parseGenericPayload, parseGenericText } from './inputs/generic.ts';
import { dispatchAlert, listEnabledOutputs } from './outputs/index.ts';
import {
  type Env,
  type NormalizedAlert,
  meetsMinPriority,
  normalizeSeverity,
} from './types.ts';

const VERSION = '1.0.0';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

type RouteKind = 'falco' | 'generic' | 'ansible' | 'alertmanager';

function matchRoute(pathname: string): { kind: RouteKind; pathToken?: string } | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/api/ansible-alert') return { kind: 'ansible' };

  const segments = clean.split('/').filter(Boolean);
  if (segments.length < 1 || segments.length > 2) return null;

  const [head, token] = segments;
  if (head === 'falco') return { kind: 'falco', pathToken: token };
  if (head === 'alert' || head === 'generic') return { kind: 'generic', pathToken: token };
  if (head === 'ansible') return { kind: 'ansible', pathToken: token };
  if (head === 'alertmanager') return { kind: 'alertmanager', pathToken: token };
  return null;
}

async function parseAlertsForRoute(request: Request, kind: RouteKind): Promise<NormalizedAlert[]> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();

  if (kind === 'generic' && contentType.startsWith('text/')) {
    const text = await request.text();
    if (!text.trim()) throw new Error('Request body is empty');
    return [parseGenericText(text)];
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new Error('Invalid JSON request body');
  }

  if (kind === 'falco') return [parseFalcoPayload(body)];
  if (kind === 'ansible') return [parseAnsiblePayload(body)];
  if (kind === 'alertmanager') return parseAlertmanagerPayload(body);
  return [parseGenericPayload(body)];
}

export interface EmailMessageLike {
  from: string;
  to: string;
  raw: ReadableStream<Uint8Array>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const minPriority = normalizeSeverity(env.MIN_PRIORITY, 'notice');

    if (request.method === 'GET' && pathname === '/health') {
      return jsonResponse({
        status: 'ok',
        service: 'signalflare',
        version: VERSION,
        min_priority: minPriority,
        outputs: listEnabledOutputs(env),
      });
    }

    const route = matchRoute(pathname);
    if (!route) {
      return jsonResponse({ ok: false, error: 'Not found' }, 404);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
    }

    const auth = await authorizeRequest(
      request,
      env,
      route.kind === 'falco' ? 'falco' : 'default',
      route.pathToken,
    );
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    let alerts: NormalizedAlert[];
    try {
      alerts = await parseAlertsForRoute(request, route.kind);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err instanceof Error ? err.message : 'Invalid payload' },
        400,
      );
    }

    const enabledOutputs = listEnabledOutputs(env);
    if (enabledOutputs.length === 0) {
      return jsonResponse({ ok: false, error: 'No notification outputs configured' }, 503);
    }

    const deliverable = alerts.filter(
      (alert) => alert.resolved || meetsMinPriority(alert.severity, minPriority),
    );

    if (deliverable.length === 0) {
      return jsonResponse({
        ok: true,
        filtered: true,
        priority: alerts[0]?.severity,
        min_priority: minPriority,
      });
    }

    const results = await Promise.all(deliverable.map((alert) => dispatchAlert(alert, env)));
    const deliveredCount = results.reduce((sum, r) => sum + r.delivered.length, 0);
    const failed = results.flatMap((r) => r.failed);
    const status = deliveredCount === 0 && failed.length > 0 ? 502 : 200;

    return jsonResponse(
      {
        ok: deliveredCount > 0,
        sent: deliverable.length,
        filtered_count: alerts.length - deliverable.length,
        delivered: [...new Set(results.flatMap((r) => r.delivered))],
        failed,
      },
      status,
    );
  },

  async email(message: EmailMessageLike, env: Env): Promise<void> {
    const raw = await new Response(message.raw).text();
    const alert = parseRawEmail(raw, { from: message.from, to: message.to });
    const minPriority = normalizeSeverity(env.MIN_PRIORITY, 'notice');
    if (!meetsMinPriority(alert.severity, minPriority)) return;
    await dispatchAlert(alert, env);
  },
};
