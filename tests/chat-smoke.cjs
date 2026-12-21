const assert = require("node:assert/strict");

const base = "http://127.0.0.1:" + (process.env.PORT || "3000");
const user = content => ({ messages: [{ role: "user", content }] });

function post(body) {
  return fetch(base + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function smoke() {
  const page = await fetch(base);
  assert.equal(page.status, 200);
  // Check the running server, not just this test process, before submitting messages.
  assert.ok((await page.text()).includes("Local article search"),
    "Expected local search. Start the server without ANTHROPIC_API_KEY for this smoke test.");

  for (const content of ["reset password", [{ type: "text", text: "reset password" }]]) {
    const res = await post(user(content));
    assert.equal(res.status, 503, "Valid messages must reach missing-key check");
    assert.match((await res.json()).error, /API key/);
  }

  for (const body of [
    "{", null, {}, { messages: [] },
    { messages: [{ role: "assistant", content: "prefill" }] },
    { messages: [{ role: "system", content: "invalid" }] },
    user("  "), user([{ type: "text", text: 17 }]), user(7),
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400, "Invalid input: " + JSON.stringify(body));
  }
  assert.equal((await post(user("a".repeat(256 * 1024)))).status, 413);
  console.log("PASS: local search page, string and content-block messages, malformed JSON, size limit, missing API key");
}

smoke().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
