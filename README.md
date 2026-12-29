# SignalFlare

Lightweight, zero-dependency alert parser and router for **Cloudflare Workers**.

Receive alerts from **Falco**, **Prometheus Alertmanager**, **Ansible**, **cron jobs**, generic HTTP webhooks, or **Cloudflare Email Routing**, normalize and filter them by severity, and fan them out to **Discord**, **Slack**, **Telegram**, **ntfy**, or any custom webhook — all within the Cloudflare Workers Free Tier.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Banawoke/SignalFlare)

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
- **Constant-time authentication**: supports `Authorization: Bearer`, `X-SignalFlare-Token`, `X-Auth-Token`, or path tokens (for clients like Falco that cannot send custom HTTP headers).
- **Auto-enabled outputs**: configure only the destination secrets you need.
- **Free Tier friendly**: stateless, single-pass execution well under the 10 ms CPU limit.

## Prerequisites

- A free [Cloudflare account](https://dash.cloudflare.com/sign-up).
- At least one destination (for example, a Discord channel webhook).
- **Only for Option 2 (CLI)** or local development: [Node.js 20+](https://nodejs.org/).

## Option 1 — 1-Click Deploy (No CLI, Recommended)

1. Click the **Deploy to Cloudflare** button at the top of this page and sign in to Cloudflare.
2. Connect your GitHub account when prompted. Cloudflare clones this repository into your account and opens the setup screen.
3. Generate a strong random `AUTH_TOKEN`:
   - **macOS / Linux**:
     ```bash
     openssl rand -hex 32
     ```
   - **Windows (PowerShell)**:
     ```powershell
     -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
     ```
4. Get your notification destination URL or token:
   - **Discord**: open your server → **Server Settings → Integrations → Webhooks → New Webhook** → pick a channel → **Copy Webhook URL**.
   - **Slack**: create an Incoming Webhook in your Slack app and copy the `https://hooks.slack.com/services/...` URL.
   - **Telegram**: create a bot with `@BotFather` (`TELEGRAM_BOT_TOKEN`) and retrieve the target `TELEGRAM_CHAT_ID`.
   - **ntfy**: pick a topic URL such as `https://ntfy.sh/<your-random-topic>` (and `NTFY_TOKEN` if authenticated).
5. On the Cloudflare setup page, fill in `AUTH_TOKEN` and `DISCORD_WEBHOOK` (or any other output secret from `.dev.vars.example`), then click **Deploy**.
   - If you skipped a secret during setup, add or edit it later in **Cloudflare Dashboard → Workers & Pages → `signalflare` → Settings → Variables and Secrets → Add → Type: Secret**.
6. Once deployed, note your Worker URL shown on the Worker overview page:
   `https://signalflare.<your-subdomain>.workers.dev`

## Option 2 — Deploy from CLI (Wrangler)

1. Clone the repository and install dev dependencies:
   ```bash
   git clone https://github.com/Banawoke/SignalFlare.git
   cd SignalFlare
   npm install
   ```
2. Authenticate Wrangler with your Cloudflare account:
   ```bash
   npx wrangler login
   ```
3. Optional: edit `wrangler.jsonc` to customize `name`, `MIN_PRIORITY`, `INSTANCE_NAME`, or a custom domain (`routes`).
4. Deploy the Worker:
   ```bash
   npx wrangler deploy
   ```
   Wrangler prints your live URL (`https://signalflare.<your-subdomain>.workers.dev`).
5. Add your secrets (run each command and paste the value when prompted):
   ```bash
   npx wrangler secret put AUTH_TOKEN
   npx wrangler secret put DISCORD_WEBHOOK
   ```
   *(You can replace or add `FALCO_TOKEN`, `SLACK_WEBHOOK_URL`, `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`, `NTFY_URL`, or `GENERIC_WEBHOOK_URL` the same way.)*

## Option 3 — Attach a Custom Domain (Optional)

If your domain is managed by Cloudflare DNS, you can serve SignalFlare on a hostname such as `https://notify.example.com`:

- **Via Dashboard**: open **Workers & Pages → `signalflare` → Settings → Domains & Routes → Add → Custom Domain**, enter `notify.example.com`, and confirm.
- **Via `wrangler.jsonc` (declarative)**: uncomment `routes` in `wrangler.jsonc` and redeploy:
  ```jsonc
  "routes": [
    { "pattern": "notify.example.com", "custom_domain": true }
  ]
  ```

Cloudflare automatically creates the DNS record and issues the TLS certificate.

## Verify Your Deployment

Replace `<URL>` with your Worker URL (e.g. `https://signalflare.<subdomain>.workers.dev` or `https://notify.example.com`) and `<AUTH_TOKEN>` with your secret token.

### 1. Health check (public)
```bash
curl https://<URL>/health
```
Expected response (`200 OK`):
```json
{"status":"ok","service":"signalflare","version":"1.0.0","min_priority":"notice","outputs":["discord"]}
```
*(No secrets or webhook URLs are ever exposed on `/health`.)*

### 2. Send a test alert (`POST /alert`)
```bash
curl -X POST https://<URL>/alert \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <AUTH_TOKEN>" \
  -d '{"source":"test","title":"SignalFlare test","message":"Hello from curl!","severity":"notice"}'
```
Expected response (`200 OK`):
```json
{"ok":true,"sent":1,"filtered_count":0,"delivered":["discord"],"failed":[]}
```

### 3. Test Falco filtering (`POST /falco/<TOKEN>`)
Below `MIN_PRIORITY` (filtered, nothing sent):
```bash
curl -X POST https://<URL>/falco/<AUTH_TOKEN> \
  -H "Content-Type: application/json" \
  -d '{"rule":"Debug test","priority":"Debug","output":"noise"}'
```
Expected response: `{"ok":true,"filtered":true,"priority":"debug","min_priority":"notice"}`.

At or above `MIN_PRIORITY` (delivered):
```bash
curl -X POST https://<URL>/falco/<AUTH_TOKEN> \
  -H "Content-Type: application/json" \
  -d '{"rule":"Notice test","priority":"Notice","output":"Falco route OK","hostname":"server-01"}'
```
Expected response: `{"ok":true,"sent":1,"filtered_count":0,"delivered":["discord"],"failed":[]}`.

## Connecting Common Sources

### Falco
In `falco.yaml`:
```yaml
json_output: true
json_include_output_property: true
http_output:
  enabled: true
  url: "https://<URL>/falco/<FALCO_TOKEN_OR_AUTH_TOKEN>"
```

Or with Docker CLI flags:
```yaml
command:
  - /usr/bin/falco
  - -o
  - json_output=true
  - -o
  - json_include_output_property=true
  - -o
  - http_output.enabled=true
  - -o
  - http_output.url=https://<URL>/falco/<FALCO_TOKEN_OR_AUTH_TOKEN>
```
*(Ensure CA certificates exist in the Falco container so HTTPS verification succeeds.)*

### Cron Job / Bash Script
```bash
PAYLOAD=$(jq -n \
  --arg source "cronjob" \
  --arg title "Backup failed on $(hostname)" \
  --arg message "restic exited with code 1" \
  --arg severity "error" \
  '{source: $source, title: $title, message: $message, severity: $severity}')

curl -fsS -X POST "https://<URL>/alert" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${AUTH_TOKEN}" \
  --data-binary "$PAYLOAD"
```
Accepted JSON aliases: `subject` for `title`, `body`/`description` for `message`, `level`/`priority` for `severity`. Plain-text requests (`Content-Type: text/plain`) use the first line as the title and the rest as the message.

### Ansible
```yaml
- name: Notify SignalFlare
  ansible.builtin.uri:
    url: "https://<URL>/ansible"
    method: POST
    headers:
      Authorization: "Bearer {{ signalflare_token }}"
    body_format: json
    body:
      hostname: "{{ inventory_hostname }}"
      summary: "Playbook execution failed"
      failed_playbooks:
        - "site.yaml"
      log_excerpt: "fatal: FAILED!"
    status_code: [200, 201, 202]
  delegate_to: localhost
  no_log: true
```

### Prometheus Alertmanager
In `alertmanager.yml`:
```yaml
receivers:
  - name: signalflare
    webhook_configs:
      - url: "https://<URL>/alertmanager"
        send_resolved: true
        http_config:
          authorization:
            credentials: "<AUTH_TOKEN>"
```

### Cloudflare Email Routing
1. In the Cloudflare dashboard, open your domain → **Email → Email Routing → Routing rules**.
2. Create a rule matching your alert address (e.g. `alerts@example.com`).
3. Set **Action** to **Send to a Worker** and choose **`signalflare`**.

Incoming messages invoke the `email()` handler, decode RFC 5322 headers (`Subject`, `From`, `To`, including UTF-8 RFC 2047 encoded words) and `text/plain` / multipart / `text/html` bodies, and forward them to your configured outputs.

## HTTP Routes & Authentication

| Method & Route | Token Checked | Description |
| :--- | :--- | :--- |
| `GET /health` | Public | Returns service status, version, `min_priority`, and enabled output names. |
| `POST /falco` / `POST /falco/:token` | `FALCO_TOKEN` (fallback `AUTH_TOKEN`) | Native Falco `http_output` JSON webhook. |
| `POST /alert` / `POST /alert/:token` | `AUTH_TOKEN` | Generic JSON or `text/plain` alert (aliases: `/generic`, `/generic/:token`). |
| `POST /ansible` / `POST /ansible/:token` | `AUTH_TOKEN` | Ansible / `ansible-pull` failure payloads (alias: `/api/ansible-alert`). |
| `POST /alertmanager` / `POST /alertmanager/:token` | `AUTH_TOKEN` | Prometheus Alertmanager v4 webhook (`firing` and `resolved`). |

Pass the token via any of:
- `Authorization: Bearer <token>`
- `X-SignalFlare-Token: <token>`
- `X-Auth-Token: <token>`
- Path suffix: `/falco/<token>`, `/alert/<token>`, `/ansible/<token>`, `/alertmanager/<token>`

## Configuration Reference

| Name | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `AUTH_TOKEN` | Secret | Yes | Primary token for `/alert`, `/ansible`, `/alertmanager`, and fallback for `/falco`. |
| `FALCO_TOKEN` | Secret | Optional | Dedicated token for `/falco` routes. |
| `MIN_PRIORITY` | Variable | Optional | Minimum severity delivered: `emergency`, `alert`, `critical`, `error`, `warning`, `notice`, `info`, `debug`. Default: `notice`. Resolved alerts bypass the filter. |
| `INSTANCE_NAME` | Variable | Optional | Label appended to output footers. |
| `DISCORD_WEBHOOK` / `DISCORD_WEBHOOK_URL` | Secret | Output | Full Discord webhook URL or `id/token` shorthand. |
| `SLACK_WEBHOOK_URL` | Secret | Output | Slack incoming webhook URL. |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Secret | Output | Telegram Bot API token and target chat ID. |
| `NTFY_URL` (+ optional `NTFY_TOKEN`) | Secret | Output | ntfy topic URL and optional Bearer token. |
| `GENERIC_WEBHOOK_URL` (+ optional `GENERIC_WEBHOOK_TOKEN`) | Secret | Output | Destination URL receiving the raw `NormalizedAlert` JSON payload. |

## Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `401 Missing authentication token` | No token header or path suffix sent. | Add `Authorization: Bearer <token>` or use `/<route>/<token>`. |
| `403 Invalid authentication token` | Wrong token value. | Verify `AUTH_TOKEN` / `FALCO_TOKEN` matches your Worker secrets. |
| `502` with `failed` entries | Destination webhook rejected the request (invalid URL, revoked webhook, or rate limit). | Check the `failed` array in the JSON response and test the destination URL directly. |
| `503 AUTH_TOKEN is not configured` | `AUTH_TOKEN` secret was not set on the Worker. | Set `AUTH_TOKEN` in **Variables and Secrets** or via `npx wrangler secret put AUTH_TOKEN`. |
| `503 No notification outputs configured` | No output secret is configured (`outputs: []` on `/health`). | Add at least one output secret (e.g. `DISCORD_WEBHOOK`). |
| `200 {"filtered": true}` | Alert severity is lower than `MIN_PRIORITY`. | Raise the alert priority or lower `MIN_PRIORITY` in `wrangler.jsonc` / dashboard. |

## Local Development & Testing

```bash
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your local test tokens/webhooks
npm run dev
```

Run checks:
```bash
npm run typecheck
npm test
```

## License

[MIT](LICENSE)
