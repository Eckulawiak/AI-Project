// The OpenRouter model cascade: busy models, reasoning models, failures.
// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";

// Test setup: the helper imports the Supabase client, which needs these to
// load, and reads the OpenRouter settings on each call. Every request below
// is faked; nothing is sent.
process.env.SUPABASE_URL ??= "http://supabase.test";
process.env.SUPABASE_API_KEY ??= "test-key";
process.env.AIAPIKEY = "test-key";
process.env.OPEN_ROUTER_URL = "https://openrouter.test/api/v1/chat/completions";
process.env.VITE_MODEL_ID_1 = "model/one";
process.env.VITE_MODEL_ID_2 = "model/two";
delete process.env.VITE_MODEL_ID_3;
// the tests below are about the two models above; the fallback has its own
process.env.AI_FALLBACK_MODEL = "none";

const { completeWithFallback, buildOpenRouterBody, configuredModels } = await import(
  "./openRouter.js"
);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const reply = (content: unknown) => json(200, { choices: [{ message: { content } }] });

// Fake OpenRouter: each call to it takes the next response from the list.
// Other requests (the Supabase usage log) succeed.
function fakeOpenRouter(responses: Array<() => Response>) {
  const calls: Array<{ model: string; body: any }> = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== process.env.OPEN_ROUTER_URL) return json(201, []);
    const body = JSON.parse(String(init?.body));
    calls.push({ model: body.model, body });
    const next = responses.shift();
    return next ? next() : json(500, { error: "no more fake responses" });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

test("a busy model is retried once before moving on", async () => {
  const fake = fakeOpenRouter([
    () => json(429, { error: { message: "rate-limited upstream" } }),
    () => reply("- Built a REST API"),
  ]);
  try {
    const text = await completeWithFallback("prompt", { feature: "RESUME", totalTimeoutMs: 45000 });
    assert.equal(text, "- Built a REST API");
    assert.deepEqual(
      fake.calls.map((c) => c.model),
      ["model/one", "model/one"],
    );
  } finally {
    fake.restore();
  }
});

test("why each model failed is reported", async () => {
  const fake = fakeOpenRouter([
    () => json(429, {}),
    () => json(429, {}),
    () => reply(""),
  ]);
  try {
    const failures: string[] = [];
    const text = await completeWithFallback("prompt", {
      feature: "RESUME",
      totalTimeoutMs: 45000,
      failures: failures as never,
    });
    assert.equal(text, null);
    assert.deepEqual(failures, ["busy", "empty"]);
  } finally {
    fake.restore();
  }
});

test("replies sent as content parts are read", async () => {
  const fake = fakeOpenRouter([() => reply([{ type: "text", text: "- Led a team of four" }])]);
  try {
    assert.equal(
      await completeWithFallback("prompt", { feature: "RESUME" }),
      "- Led a team of four",
    );
  } finally {
    fake.restore();
  }
});

test("resume requests ask reasoning models to think briefly", () => {
  const body = buildOpenRouterBody("model/one", "prompt", { lightReasoning: true });
  assert.deepEqual(body.reasoning, { effort: "low", exclude: true });
  assert.equal("reasoning" in buildOpenRouterBody("model/one", "prompt"), false);
});

// Test report G-04/G-08: a model's share of the time left can come out as a
// fraction of a millisecond, which AbortSignal.timeout rejects. The model
// must still be tried instead of failing instantly.
test("a fractional time share still gives the model a try", async () => {
  // 3001 ms shared by two models is 1500.5 ms each
  const fake = fakeOpenRouter([() => reply("- Answered by the first model")]);
  try {
    const failures: string[] = [];
    const text = await completeWithFallback("prompt", {
      feature: "RESUME",
      timeoutMs: 5000,
      totalTimeoutMs: 3001,
      failures: failures as never,
    });
    assert.equal(text, "- Answered by the first model");
    assert.deepEqual(failures, []);
  } finally {
    fake.restore();
  }
});

test("after the first model times out, the backup model answers", async () => {
  // model/one never replies until the gateway gives up on it; model/two answers
  const models: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== process.env.OPEN_ROUTER_URL) return json(201, []);
    const model = JSON.parse(String(init?.body)).model;
    models.push(model);
    if (model === "model/two") return reply("- Answered by the backup model");
    return new Promise<Response>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("test hung")), 10000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(init.signal!.reason);
      });
    });
  }) as typeof fetch;
  try {
    const failures: string[] = [];
    const text = await completeWithFallback("prompt", {
      feature: "RESUME",
      timeoutMs: 1200,
      totalTimeoutMs: 3001,
      failures: failures as never,
    });
    assert.equal(text, "- Answered by the backup model");
    assert.deepEqual(failures, ["timeout"]);
    assert.deepEqual(models, ["model/one", "model/two"]);
  } finally {
    globalThis.fetch = real;
  }
});

test("the free router is tried after the configured models by default", () => {
  assert.deepEqual(configuredModels({ VITE_MODEL_ID_1: "a/one:free", VITE_MODEL_ID_3: "c/three:free" }), [
    "a/one:free",
    "c/three:free",
    "openrouter/free",
  ]);
  // more than three models, duplicates dropped
  assert.deepEqual(
    configuredModels({
      VITE_MODEL_ID_1: "a",
      VITE_MODEL_ID_2: "b",
      VITE_MODEL_ID_3: "c",
      VITE_MODEL_ID_4: "d",
      VITE_MODEL_ID_5: "a",
      AI_FALLBACK_MODEL: "d",
    }),
    ["a", "b", "c", "d"],
  );
  assert.deepEqual(configuredModels({ VITE_MODEL_ID_1: "a", AI_FALLBACK_MODEL: "none" }), ["a"]);
  assert.deepEqual(configuredModels({ VITE_MODEL_ID_1: "a", AI_FALLBACK_MODEL: "x/y" }), ["a", "x/y"]);
  // no models configured: AI stays off, the fallback alone doesn't turn it on
  assert.deepEqual(configuredModels({}), []);
});

test("when every named model fails, the free router answers", async () => {
  process.env.AI_FALLBACK_MODEL = "openrouter/free";
  const fake = fakeOpenRouter([
    () => json(502, { error: { message: "Provider returned error" } }),
    () => json(500, { error: { message: "Provider returned error" } }),
    () => json(200, { model: "z-ai/glm-5.3:free", choices: [{ message: { content: "- Picked by the router" } }] }),
  ]);
  try {
    const failures: string[] = [];
    const text = await completeWithFallback("prompt", {
      feature: "SKILL_SUGGEST",
      totalTimeoutMs: 45000,
      failures: failures as never,
    });
    assert.equal(text, "- Picked by the router");
    assert.deepEqual(failures, ["error", "error"]);
    assert.deepEqual(
      fake.calls.map((c) => c.model),
      ["model/one", "model/two", "openrouter/free"],
    );
  } finally {
    process.env.AI_FALLBACK_MODEL = "none";
    fake.restore();
  }
});
