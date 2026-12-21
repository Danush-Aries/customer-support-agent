# Customer Support Agent

An example support chat for a SaaS help desk. Ask about password resets, billing, two-factor authentication or another topic in the [ten sample articles](data/knowledge-base.json). The conversation stays in browser memory until you reset it or reload the page.

## Run locally

Use Node.js 22 or 24 and npm.

```sh
git clone https://github.com/Danush-Aries/customer-support-agent.git
cd customer-support-agent
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Without a key, the browser searches the bundled articles locally and shows the best match without sending chat requests. Direct requests to `POST /api/chat` still return HTTP 503 for valid messages when no key is configured.

For live replies, copy `.env.example` to `.env.local`, set the server-only `ANTHROPIC_API_KEY` and restart Next.js. Your Anthropic account needs access to Claude Sonnet 4.6. Requests can incur charges. Use sample data because messages, previous answers and retrieved article text go to the provider. Keep keys out of source control.

Try **How do I reset my password?** Look for an answer that cites the password reset article. Press Shift+Enter for a new line or use the reset button to clear the conversation.

## AI chat request flow

1. The Next.js 16 chat page sends the conversation to `POST /api/chat`. The route limits the request body to 256 KiB, validates messages and requires a final user turn.
2. [Keyword retrieval](lib/rag.ts) ranks the bundled articles against that turn. The best three positive matches become model context. The server requests ephemeral caching for the combined prompt and context. Cache hits depend on provider rules and prompt reuse.
3. The server forwards text and available thinking summaries as server-sent events. The UI can expand the provider summary. It displays source chips only for article IDs that the model reports and retrieval returned. Check cited policies against the original articles.
4. A final metadata line supplies the estimated mood and escalation suggestion. Missing or invalid mood defaults to neutral. A frustrated mood plus a positive escalation flag shows guidance on reaching support. The demo has no live queue or ticketing integration.

## Verification without a paid account

With no API key in the environment or local dotenv files, run these commands after installation.

```sh
npm run lint
npm run typecheck
npm run build
node --test tests/provider.cjs
npm audit --omit=dev
npm run start -- --hostname 127.0.0.1
```

While the server runs, open another terminal in the project and run `node tests/chat-smoke.cjs`. It checks the page and input errors, including invalid JSON, an oversized body and missing credentials. Set `PORT` if the app uses another port.

The provider tests start their own production server on port 3198 (override with `TEST_PORT`) and a loopback HTTP fixture. They exercise the Anthropic SDK, retrieval, streaming, metadata validation, rate limiting responses and recovery. Live model quality, billing and cache savings need separate evaluation. The [validation workflow](.github/workflows/validate.yml) runs both suites.

## Deployment and contributions

Run the production server behind an authenticated gateway with per-user rate limits and spend controls before accepting public traffic. Preserve streaming responses and disable proxy buffering for `/api/chat`. The demo does not provide account authentication or tenant isolation.

To extend coverage, add an article with a unique ID, title, category, keywords and content. Update retrieval fixtures, rebuild to include the changed JSON and run both suites. Include a sample query and expected article IDs in your PR.

[MIT license](LICENSE)
