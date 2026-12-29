# SignalFlare

Lightweight, zero-dependency alert parser and router built for **Cloudflare Workers**.

Receive alerts from **Falco**, **Prometheus Alertmanager**, **Ansible**, **cron jobs**, generic HTTP webhooks, or **Cloudflare Email Routing**, normalize and filter them by severity, and fan them out to **Discord**, **Slack**, **Telegram**, **ntfy**, or any custom webhook — all within the Cloudflare Workers Free Tier.

## Architecture

```
Falco           ─┐
Ansible / Cron  ─┼─► SignalFlare Worker ─► Severity Filter ─┬─► Discord
Alertmanager    ─┤   (auth + parse)        (MIN_PRIORITY)   ├─► Slack
Generic Webhook ─┤                                          ├─► Telegram
Email Routing   ─┘                                          ├─► ntfy
                                                            └─► Generic Webhook
```

- **Zero runtime dependencies**: pure TypeScript on Web Standards (`fetch`, WebCrypto SHA-256).
- **Constant-time authentication**: supports `Authorization: Bearer`, `X-SignalFlare-Token`, `X-Auth-Token`, or path tokens (useful for clients like Falco that do not support custom HTTP headers).
- **Auto-enabled outputs**: configure only the destination secrets you need.
- **Free Tier friendly**: stateless, single-pass execution well under the 10 ms CPU limit.

## Quick Start

1. Clone and install dev dependencies:
   ```bash
   git clone https://github.com/Banawoke/SignalFlare.git
   cd SignalFlare
   npm install
   cp wrangler.jsonc.example wrangler.jsonc
   ```

2. Edit `wrangler.jsonc` (set your Worker name, optional custom domain, and `MIN_PRIORITY`).

3. Deploy and set secrets:
   ```bash
   npx wrangler deploy
   npx wrangler secret put AUTH_TOKEN
   npx wrangler secret put DISCORD_WEBHOOK
   ```

4. Verify:
   ```bash
   curl https://<your-worker-url>/health
   ```

## HTTP Routes

| Method & Route | Auth Token | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns service status, version, `min_priority`, and enabled output names (no secrets). |
| `POST /falco` / `POST /falco/:token` | `FALCO_TOKEN` (fallback `AUTH_TOKEN`) | Native Falco `http_output` JSON webhook. |
| `POST /alert` / `POST /alert/:token` | `AUTH_TOKEN` | Generic JSON or `text/plain` alert (aliases: `/generic`, `/generic/:token`). |
| `POST /ansible` / `POST /ansible/:token` | `AUTH_TOKEN` | Ansible / `ansible-pull` failure payloads (alias: `/api/ansible-alert`). |
| `POST /alertmanager` / `POST /alertmanager/:token` | `AUTH_TOKEN` | Prometheus Alertmanager v4 webhook (`firing` and `resolved`). |

### Authentication

Provide the token via any of:
- `Authorization: Bearer <token>`
- `X-SignalFlare-Token: <token>`
- `X-Auth-Token: <token>`
- Path suffix: `/falco/<token>`, `/alert/<token>`, `/ansible/<token>`, `/alertmanager/<token>`

## Input Payload Examples

### Generic JSON (`POST /alert`)
```json
{
  "source": "cronjob",
  "title": "Backup failed",
  "message": "restic returned exit code 1",
  "severity": "error",
  "hostname": "server-01",
  "fields": { "Job": "nightly-backup" },
  "tags": ["backup"],
  "url": "https://status.example.com"
}
```
Aliases accepted: `subject` for `title`, `body`/`description` for `message`, `level`/`priority` for `severity`. Plain-text requests (`Content-Type: text/plain`) use the first line as the title and the rest as the message.

### Falco (`falco.yaml`)
```yaml
json_output: true
json_include_output_property: true
http_output:
  enabled: true
  url: "https://notify.example.com/falco/<FALCO_TOKEN>"
```

### Ansible (`POST /ansible`)
```json
{
  "hostname": "laptop-01",
  "target_host": "workstations",
  "summary": "Playbook run failed",
  "failed_playbooks": ["playbook-desktop.yaml"],
  "log_excerpt": "fatal: [laptop-01]: FAILED!"
}
```

### Cloudflare Email Routing
Bind an Email Routing rule in the Cloudflare dashboard to your deployed SignalFlare Worker. Incoming messages invoke the `email()` handler, decode RFC 5322 headers (`Subject`, `From`, `To`, including RFC 2047 UTF-8 encoded words) and `text/plain` / multipart / `text/html` bodies, and dispatch them to your configured outputs.

## Configuration

| Variable / Secret | Required | Description |
| :--- | :--- | :--- |
| `AUTH_TOKEN` | Yes | Primary token for `/alert`, `/ansible`, `/alertmanager`, and fallback for `/falco`. |
| `FALCO_TOKEN` | Optional | Dedicated token for `/falco` routes. |
| `MIN_PRIORITY` | Optional | Minimum severity delivered (`emergency`, `alert`, `critical`, `error`, `warning`, `notice`, `info`, `debug`). Default: `notice`. Resolved alerts bypass the filter. |
| `INSTANCE_NAME` | Optional | Label appended to output footers. |
| `DISCORD_WEBHOOK` / `DISCORD_WEBHOOK_URL` | Output | Full Discord webhook URL or `id/token` shorthand. |
| `SLACK_WEBHOOK_URL` | Output | Slack incoming webhook URL. |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Output | Telegram Bot API token and target chat ID. |
| `NTFY_URL` (+ optional `NTFY_TOKEN`) | Output | ntfy topic URL and optional Bearer token. |
| `GENERIC_WEBHOOK_URL` (+ optional `GENERIC_WEBHOOK_TOKEN`) | Output | Destination URL receiving the raw `NormalizedAlert` JSON payload. |

## Development

```bash
npm run typecheck
npm test
```

## License

[MIT](LICENSE)
