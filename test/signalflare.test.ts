import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { authorizeRequest, constantTimeEqual } from '../src/auth.ts';
import worker from '../src/index.ts';
import { parseAlertmanagerPayload } from '../src/inputs/alertmanager.ts';
import { parseAnsiblePayload } from '../src/inputs/ansible.ts';
import { parseRawEmail } from '../src/inputs/email.ts';
import { parseFalcoPayload } from '../src/inputs/falco.ts';
import { parseGenericPayload } from '../src/inputs/generic.ts';
import { buildDiscordPayload, resolveDiscordWebhook } from '../src/outputs/discord.ts';
import { type Env, meetsMinPriority, normalizeSeverity } from '../src/types.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return calls;
}

describe('severity and filtering', () => {
  it('normalizes aliases and ranks severity properly', () => {
    assert.equal(normalizeSeverity('CRIT'), 'critical');
    assert.equal(normalizeSeverity('warn'), 'warning');
    assert.equal(normalizeSeverity('Informational'), 'info');
    assert.equal(meetsMinPriority('critical', 'notice'), true);
    assert.equal(meetsMinPriority('notice', 'notice'), true);
    assert.equal(meetsMinPriority('info', 'notice'), false);
    assert.equal(meetsMinPriority('debug', 'notice'), false);
  });
});

describe('auth', () => {
  it('compares tokens in constant time', async () => {
    assert.equal(await constantTimeEqual('secret-a', 'secret-a'), true);
    assert.equal(await constantTimeEqual('secret-a', 'secret-b'), false);
    assert.equal(await constantTimeEqual('short', 'much-longer-secret'), false);
  });

  it('enforces configured tokens and returns proper status codes', async () => {
    const env: Env = { AUTH_TOKEN: 'main-secret', FALCO_TOKEN: 'falco-secret' };

    const missing = await authorizeRequest(new Request('https://example.com/alert', { method: 'POST' }), env, 'default');
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 401);

    const wrong = await authorizeRequest(
      new Request('https://example.com/alert', {
        method: 'POST',
        headers: { Authorization: 'Bearer nope' },
      }),
      env,
      'default',
    );
    assert.equal(wrong.ok, false);
    assert.equal(wrong.status, 403);

    const validBearer = await authorizeRequest(
      new Request('https://example.com/alert', {
        method: 'POST',
        headers: { Authorization: 'Bearer main-secret' },
      }),
      env,
      'default',
    );
    assert.equal(validBearer.ok, true);

    const validFalcoPath = await authorizeRequest(
      new Request('https://example.com/falco/falco-secret', { method: 'POST' }),
      env,
      'falco',
      'falco-secret',
    );
    assert.equal(validFalcoPath.ok, true);

    const falcoFallback = await authorizeRequest(
      new Request('https://example.com/falco/main-secret', { method: 'POST' }),
      env,
      'falco',
      'main-secret',
    );
    assert.equal(falcoFallback.ok, true);

    const unconfigured = await authorizeRequest(new Request('https://example.com/alert', { method: 'POST' }), {}, 'default');
    assert.equal(unconfigured.ok, false);
    assert.equal(unconfigured.status, 503);
  });
});

describe('input parsers', () => {
  it('parses Falco payloads with key output fields', () => {
    const alert = parseFalcoPayload({
      rule: 'Terminal shell in container',
      priority: 'Notice',
      output: 'Shell spawned in container app',
      time: '2026-12-29T19:00:00Z',
      hostname: 'node-1',
      source: 'syscall',
      tags: ['container', 'shell'],
      output_fields: {
        'container.name': 'api',
        'user.name': 'root',
        'proc.cmdline': 'sh -i',
      },
    });
    assert.equal(alert.source, 'falco');
    assert.equal(alert.severity, 'notice');
    assert.equal(alert.title, '[Falco] Terminal shell in container');
    assert.equal(alert.hostname, 'node-1');
    assert.ok(alert.fields?.some((f) => f.name === 'Container' && f.value === 'api'));
    assert.ok(alert.fields?.some((f) => f.name === 'Command' && f.value === 'sh -i'));
  });

  it('parses generic JSON and text payloads', () => {
    const jsonAlert = parseGenericPayload({
      source: 'cronjob',
      subject: 'Backup failed',
      body: 'Restic exited with code 1',
      level: 'error',
      fields: { host: 'srv-1' },
    });
    assert.equal(jsonAlert.source, 'cronjob');
    assert.equal(jsonAlert.title, 'Backup failed');
    assert.equal(jsonAlert.severity, 'error');
    assert.equal(jsonAlert.fields?.[0].name, 'host');

    const textAlert = parseGenericPayload('Disk nearly full\n/var is at 95%');
    assert.equal(textAlert.title, 'Disk nearly full');
    assert.equal(textAlert.message, '/var is at 95%');
  });

  it('parses Ansible failure payloads', () => {
    const alert = parseAnsiblePayload({
      hostname: 'laptop-1',
      target_host: 'albt_laptop',
      summary: 'Pull run failed',
      failed_playbooks: ['playbook-desktop.yaml'],
      log_excerpt: 'FAILED! => msg: boom',
    });
    assert.equal(alert.source, 'ansible');
    assert.equal(alert.severity, 'error');
    assert.ok(alert.title.includes('laptop-1'));
    assert.ok(alert.message.includes('playbook-desktop.yaml'));
  });

  it('parses Alertmanager firing and resolved alerts', () => {
    const alerts = parseAlertmanagerPayload({
      alerts: [
        {
          status: 'firing',
          labels: { alertname: 'HighCPU', severity: 'critical', instance: 'srv-1' },
          annotations: { summary: 'CPU > 90%', description: 'Sustained load' },
        },
        {
          status: 'resolved',
          labels: { alertname: 'HighCPU', severity: 'critical', instance: 'srv-1' },
        },
      ],
    });
    assert.equal(alerts.length, 2);
    assert.equal(alerts[0].severity, 'critical');
    assert.equal(alerts[0].resolved, false);
    assert.equal(alerts[1].resolved, true);
    assert.equal(alerts[1].title, '[Resolved] HighCPU');
  });

  it('parses multipart RFC822 emails with encoded subjects', () => {
    const raw = [
      'From: Alerts <alerts@example.com>',
      'To: ops@example.com',
      'Subject: =?UTF-8?Q?Alerte_syst=C3=A8me?=',
      'Content-Type: multipart/alternative; boundary="bnd"',
      '',
      '--bnd',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Service =C3=A9chou=C3=A9 sur srv-1',
      '--bnd--',
    ].join('\r\n');

    const alert = parseRawEmail(raw);
    assert.equal(alert.source, 'email');
    assert.equal(alert.title, 'Alerte système');
    assert.equal(alert.message, 'Service échoué sur srv-1');
    assert.ok(alert.fields?.some((f) => f.name === 'From' && f.value.includes('alerts@example.com')));
  });
});

describe('discord output', () => {
  it('accepts full webhook URL or id/token shorthand', () => {
    assert.equal(
      resolveDiscordWebhook({ DISCORD_WEBHOOK: '123456/abcdef' }),
      'https://discord.com/api/webhooks/123456/abcdef',
    );
    assert.equal(
      resolveDiscordWebhook({ DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/xyz' }),
      'https://discord.com/api/webhooks/123/xyz',
    );
  });

  it('truncates oversized embeds to stay within Discord limits', () => {
    const payload = buildDiscordPayload(
      {
        source: 'test',
        title: 'T'.repeat(400),
        message: 'M'.repeat(6000),
        severity: 'critical',
        timestamp: '2026-12-29T19:00:00Z',
        fields: Array.from({ length: 15 }, (_, i) => ({
          name: `Field ${i}`,
          value: 'V'.repeat(1500),
        })),
      },
      'demo',
    ) as { embeds: Array<{ title: string; description: string; color: number; fields?: Array<{ value: string }> }> };

    const embed = payload.embeds[0];
    assert.equal(embed.color, 0xe74c3c);
    assert.equal(embed.title.length, 256);
    assert.equal(embed.description.length, 4096);
    const totalChars =
      embed.title.length +
      embed.description.length +
      (embed.fields ?? []).reduce((acc, f) => acc + f.value.length + 10, 0);
    assert.ok(totalChars <= 5850);
  });
});

describe('worker fetch handler', () => {
  it('exposes public /health without leaking secrets', async () => {
    const env: Env = {
      AUTH_TOKEN: 'super-secret',
      DISCORD_WEBHOOK: 'https://discord.com/api/webhooks/123/secret',
      MIN_PRIORITY: 'warning',
    };
    const res = await worker.fetch(new Request('https://notify.example.com/health'), env);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes('super-secret'));
    assert.ok(!text.includes('discord.com'));
    const body = JSON.parse(text) as { status: string; outputs: string[]; min_priority: string };
    assert.equal(body.status, 'ok');
    assert.equal(body.min_priority, 'warning');
    assert.deepEqual(body.outputs, ['discord']);
  });

  it('filters Falco events below MIN_PRIORITY', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    const env: Env = {
      AUTH_TOKEN: 'tok',
      MIN_PRIORITY: 'notice',
      DISCORD_WEBHOOK: '123/abc',
    };

    const res = await worker.fetch(
      new Request('https://notify.example.com/falco/tok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rule: 'Debug Rule', priority: 'Debug', output: 'noise' }),
      }),
      env,
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { filtered: boolean };
    assert.equal(body.filtered, true);
    assert.equal(calls.length, 0);
  });

  it('fans out alerts to all configured outputs', async () => {
    const calls = mockFetch(() => new Response(null, { status: 204 }));
    const env: Env = {
      AUTH_TOKEN: 'tok',
      DISCORD_WEBHOOK: '123/abc',
      SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T/B/X',
      NTFY_URL: 'https://ntfy.sh/test-topic',
    };

    const res = await worker.fetch(
      new Request('https://notify.example.com/alert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok',
        },
        body: JSON.stringify({ title: 'Test alert', message: 'Hello world', severity: 'warning' }),
      }),
      env,
    );

    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; delivered: string[]; failed: unknown[] };
    assert.equal(body.ok, true);
    assert.deepEqual(body.delivered.sort(), ['discord', 'ntfy', 'slack']);
    assert.equal(body.failed.length, 0);
    assert.equal(calls.length, 3);
  });
});
