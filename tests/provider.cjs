// The real SDK calls a loopback server. No credentials or external service needed.
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { test, before, after } = require("node:test");

const host = "127.0.0.1";
let app;
let base;
const requests = [];

const provider = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  requests.push(request);
  const query = request.messages.at(-1).content;
  if (query === "rate limit") {
    res.writeHead(429, { "content-type": "application/json", "x-should-retry": "false" });
    res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "internal details" } }));
    return;
  }

  res.writeHead(200, { "content-type": "text/event-stream" });
  function emit(type, payload = {}) {
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`);
  }
  emit("message_start", { message: {
    id: "msg_fixture", type: "message", role: "assistant", content: [],
    model: request.model, usage: { input_tokens: 2, output_tokens: 0 },
  } });
  emit("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "" } });
  emit("content_block_delta", { index: 0, delta: { type: "thinking_delta", thinking: "Mock summary" } });
  emit("content_block_stop", { index: 0 });
  emit("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
  const metadata = query === "invalid metadata"
    ? { mood: "bad", sources: "kb-001", suggestAgent: "false" }
    : { mood: "frustrated", sources: ["kb-001", "untrusted", "kb-001"], suggestAgent: true };
  const answer = query === "empty reply" ? "" : "See [kb-001].";
  for (const text of [answer, "\nMETA", "DATA: " + JSON.stringify(metadata)]) {
    emit("content_block_delta", { index: 1, delta: { type: "text_delta", text } });
  }
  emit("content_block_stop", { index: 1 });
  emit("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 10 } });
  emit("message_stop");
  res.end();
});

before(async () => {
  provider.listen(0, host);
  await once(provider, "listening");
  const port = Number(process.env.TEST_PORT || 3198);
  base = `http://${host}:${port}`;
  app = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-H", host, "-p", String(port)], {
    env: {
      PATH: process.env.PATH,
      NEXT_TELEMETRY_DISABLED: "1",
      ANTHROPIC_API_KEY: "local-test-only",
      ANTHROPIC_BASE_URL: `http://${host}:${provider.address().port}`,
    },
    stdio: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    if (app.exitCode !== null) throw new Error("Server exited early");
    if (await fetch(base).then(r => r.ok, () => false)) return;
    await delay(300);
  }
  throw new Error("Server timed out");
});

after(() => {
  app?.kill();
  provider.close();
  provider.closeAllConnections();
});

async function chat(content) {
  const res = await fetch(base + "/api/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content }] }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  return (await res.text()).trim().split("\n\n").map(line => JSON.parse(line.slice(6)));
}

test("RAG, cache directive, streaming, source filtering and escalation", async () => {
  const events = await chat([{ type: "text", text: "reset password" }]);
  const sent = requests.at(-1);
  assert.match(sent.system[0].text, /\[kb-001\] How to Reset Your Password/);
  assert.equal(sent.system[0].cache_control.type, "ephemeral");
  assert.equal(sent.thinking.type, "enabled");
  assert.equal(events[0].sources[0].id, "kb-001");
  assert.equal(events.find(e => e.type === "thinking_delta").delta, "Mock summary");
  assert.equal(events.find(e => e.type === "text_delta").delta, "See [kb-001].");
  assert.deepEqual(events.at(-1), { type: "done", mood: "frustrated", sources: ["kb-001"], suggestAgent: true });
});

test("invalid provider fields fall back to safe defaults", async () => {
  const events = await chat("invalid metadata");
  assert.deepEqual(events.at(-1), { type: "done", mood: "neutral", sources: [], suggestAgent: false });
});

test("metadata alone is not a usable assistant turn", async () => {
  const events = await chat("empty reply");
  assert.equal(events.at(-1).type, "error");
  assert.ok(!events.some(event => event.type === "done"));
});

test("rate limit emits a safe error, then a new request succeeds", async () => {
  const event = (await chat("rate limit")).at(-1);
  assert.equal(event.type, "error");
  assert.match(event.message, /busy/);
  assert.doesNotMatch(event.message, /internal details/);
  assert.equal((await chat("password reset")).at(-1).type, "done");
});
