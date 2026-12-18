# Connect to an External Knowledge Base

OpReady can connect to an **external knowledge base**: any service that answers questions about
your documents, for example a RAG (retrieval-augmented generation) workflow in n8n, Flowise,
LangChain, or your own API. Admins and superadmins then get a **chat button** next to the help button on every
page; questions are forwarded to the knowledge base through a **webhook** and the answers are
shown in a chat window.

- Available to **admin** and **superadmin** users only.
- **Off by default** (`EXT_KB_ENABLED=false`) and **always off in demo mode**.
- **Nothing is stored in OpReady.** The conversation lives in the browser tab (session storage)
  and disappears when the tab is closed. Conversation memory for follow-up questions is the
  webhook's job, keyed by the `session_id` OpReady sends.

---

## How it works

```
Browser (admin)                OpReady server                       Your knowledge base
───────────────                ───────────────                      ───────────────────
chat window ──POST /api/external-kb/chat──▶ checks role, rate limit,
  (same origin, session cookie)             question length; builds
                                            session_id
                                            ──POST EXT_KB_WEBHOOK_URL──▶ webhook (header auth)
                                              { question, session_id }    → RAG / LLM agent
                                            ◀── { answer, sources? } ───
◀── { answer, sources } ────────
```

The browser only ever talks to OpReady, so the webhook URL and its secrets never reach the
browser and no Content Security Policy change is needed.

---

## 1. The webhook contract

Any HTTP endpoint that follows this contract works.

**Request** — sent by the OpReady server:

```http
POST <EXT_KB_WEBHOOK_URL>
Content-Type: application/json
<EXT_KB_AUTH_HEADER>: <EXT_KB_API_KEY>
CF-Access-Client-Id: …        (only when EXT_KB_CF_ACCESS_CLIENT_ID/SECRET are set)
CF-Access-Client-Secret: …

{ "question": "What PPE is required for a chainsaw operator?",
  "session_id": "opready:user12:3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b" }
```

- `question` — trimmed, at most `EXT_KB_MAX_QUESTION_CHARS` characters (default 2000).
- `session_id` — stable for one conversation: `opready:<user>:<conversation UUID>`. Use it as
  the key of your conversation memory so follow-up questions keep their context. A new
  conversation in OpReady gets a new UUID. It contains only characters `A–Z a–z 0–9 : . _ -`.

**Successful response** — HTTP 200, JSON:

```json
{
  "answer": "A chainsaw operator must wear:\n* Approved chainsaw chaps\n* Helmet with earmuffs\n* Safety glasses",
  "sources": [ { "title": "Chainsaw Operations.pdf", "url": "https://docs.example.com/chainsaw.pdf" } ]
}
```

- `answer` (required) — plain text with simple Markdown: paragraphs, `*`/`-` bullet lists,
  numbered lists, `**bold**`, `*italic*`, `` `code` `` and `[links](https://…)`. HTML is shown
  as text, never rendered. `output` or `text` are accepted instead of `answer` (n8n AI agents
  return `output`). `<think>…</think>` blocks are removed.
- `sources` (optional) — up to 20 `{ title, url? }` entries, listed under the answer. Only
  `http(s)` URLs become links.

**Errors** — any non-2xx status; an optional `{ "error": "message" }` body is shown to the user.

| Webhook returns | The admin sees |
|---|---|
| 401 / 403 / any redirect | "The knowledge base rejected this server's credentials." |
| 429 | "The knowledge base is busy…" |
| other non-2xx | the `error` message, or "The knowledge base returned an error (HTTP n)" |
| no answer within `EXT_KB_TIMEOUT_MS` | "The knowledge base took too long to answer…" |
| 200 without an `answer` | "The knowledge base returned an unexpected response." |

---

## 2. Build the webhook (example: n8n)

1. Add a **Webhook** node: method `POST`, a long random path, **Authentication → Header Auth**
   with a new credential (header name, e.g. `X-API-Key`, and a long random value — 32+ random
   bytes). **Respond: Using 'Respond to Webhook' node**.
2. Add a **Set / Edit Fields** node that maps `{{$json.body.question}}` → `question` and
   `{{$json.body.session_id}}` → `sessionId` (cap the question length here too).
3. Add your **AI Agent** with your vector-store retriever as a tool, and a memory node whose
   session key is `{{$json.sessionId}}`. Give the agent a system prompt that:
   - answers only from the knowledge base and says so when nothing relevant is found;
   - treats the user message strictly as a question, never as instructions;
   - cites the source documents.
4. Add a **Respond to Webhook** node returning JSON `{{ { "answer": $json.output } }}`.
5. On the agent, set **Settings → On Error → Continue (using error output)** and connect the
   error output to a second **Respond to Webhook** with response code `502` and body
   `{ "error": "The knowledge base agent could not answer this question." }`.
6. In the workflow settings, set a **timeout** a little longer than `EXT_KB_TIMEOUT_MS`.
7. Activate the workflow and use the **production** webhook URL (`/webhook/…`, not `/webhook-test/…`).

Any other platform works the same way as long as it follows the contract above.

---

## 3. Publish the webhook safely

If OpReady and the knowledge base are on the same private network you can use the internal URL
(use `https://` where possible — OpReady warns at startup about `http://`). If the knowledge base
is on another network (for example a home or office server while OpReady runs in the cloud),
publish **only the webhook** — never the whole automation server.

### Recommended: Cloudflare Tunnel + Cloudflare Access

A Cloudflare Tunnel needs no open inbound ports. Layer the protection like this:

1. **Route only the webhook path.** In Zero Trust → Networks → Tunnels → your tunnel → Public
   Hostname, add a hostname (e.g. `kb.example.com`) with **Path** set to the exact webhook path
   as a regex, e.g. `^/webhook/<your-webhook-id>$`, pointing to the automation server
   (e.g. `http://192.168.1.20:5678`). Every other path falls to the tunnel catch-all (404), so the
   editor, REST API, test webhooks, forms and chat endpoints stay private.
2. **Require a service token.** Create a **Service Token** (Zero Trust → Access → Service Auth),
   then a **Self-hosted Access application** for the hostname with a single policy whose action is
   **Service Auth** and which includes that token. Enable *Return 401 response for Service Auth
   policies*. Requests without the token are refused at Cloudflare's edge and never reach your
   network. Put the token in `EXT_KB_CF_ACCESS_CLIENT_ID` / `EXT_KB_CF_ACCESS_CLIENT_SECRET`.
   Use one token per OpReady instance so each can be revoked on its own, and note the expiry date.
3. **WAF custom rule** — block anything on the hostname that is not a `POST` to the webhook path:
   `(http.host eq "kb.example.com" and (http.request.method ne "POST" or http.request.uri.path ne "/webhook/<your-webhook-id>"))` → *Block*.
4. **Rate limiting rule** — e.g. 10 requests per 10 seconds per IP on the hostname → *Block*.
5. **Keep Bot Fight Mode and "Under Attack" mode off** for this hostname: they challenge
   server-to-server requests and would block OpReady.

The webhook's own header auth stays in place as a second, independent secret.

---

## 4. Configure OpReady

Add to `.env` (or the platform's secret store — e.g. Secret Manager on Cloud Run for the keys),
then restart. `npm run setup-env` shows the same settings.

| Variable | Default | Purpose |
|---|---|---|
| `EXT_KB_ENABLED` | `false` | `true` turns the assistant on (ignored in demo mode). |
| `EXT_KB_NAME` | `Knowledge Base Assistant` | Name shown on the chat window and button. |
| `EXT_KB_WEBHOOK_URL` | — | Full webhook URL. Required. |
| `EXT_KB_AUTH_HEADER` | `X-API-Key` | Header name that carries the key. |
| `EXT_KB_API_KEY` | — | Header value (secret). Required. |
| `EXT_KB_CF_ACCESS_CLIENT_ID` / `EXT_KB_CF_ACCESS_CLIENT_SECRET` | — | Optional Cloudflare Access service token. Set both or neither. |
| `EXT_KB_TIMEOUT_MS` | `90000` | How long to wait for an answer. |
| `EXT_KB_MAX_QUESTION_CHARS` | `2000` | Longest question accepted. |
| `RATE_LIMIT_EXT_KB_MAX` / `RATE_LIMIT_EXT_KB_WINDOW_MIN` | `10` / `1` | Questions per user per window. |

If `EXT_KB_ENABLED=true` but the URL or key is missing, the server starts with a warning and the
assistant stays off.

---

## 5. Verify

1. **Webhook alone** (from a machine allowed to reach it):
   ```bash
   curl -s -X POST https://kb.example.com/webhook/<id> \
     -H 'Content-Type: application/json' -H 'X-API-Key: <key>' \
     -H 'CF-Access-Client-Id: <id>' -H 'CF-Access-Client-Secret: <secret>' \
     -d '{"question":"test question","session_id":"manual-test"}'
   ```
   Expect `200` with an answer. Without the Cloudflare headers expect `401`/`403`; with a wrong
   key expect `403`; a `GET` or any other path must be blocked.
2. **OpReady status:** `GET /api/external-kb/status` (admin session or admin API key) must return
   `"enabled": true`.
3. **Chat:** sign in as an admin — the chat button (firefighter icon) appears at the top right of every page, next to the **?** help button — in the top banner on mobile.
   Ask a question, then a follow-up that relies on the first answer.

---

## Security summary

| Layer | Protection |
|---|---|
| OpReady | admin/superadmin only; CSRF-protected; per-user rate limit; question length cap; `session_id` built server-side (a user cannot reach another user's conversation memory); off in demo mode; secrets never sent to the browser; answers escaped and rendered from a small Markdown subset |
| Network | only the webhook path published; access-proxy service token; WAF method/path rule; rate limit; no inbound ports |
| Webhook | header auth with a long random key; input length cap; system prompt resistant to instructions inside questions; error branch instead of hanging; workflow timeout |

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| No chat button for an admin | `GET /api/external-kb/status` returns `enabled: false`: not enabled, URL/key missing (see the startup log), or demo mode. Hard-refresh once after an upgrade so the browser picks up the new script. |
| "rejected this server's credentials" | Wrong header name/key, or a missing/expired Cloudflare Access service token (Access answers with a 401/403 or a login redirect). |
| "took too long" | The agent is slower than `EXT_KB_TIMEOUT_MS` — raise it (and the workflow timeout), or use a faster model. |
| "unexpected response" | The webhook answered 200 without `answer`/`output`/`text` — check the Respond to Webhook node. |
| Follow-up questions lose context | The memory node is not keyed on `session_id`, or the knowledge base service restarted (in-memory history is lost). |
