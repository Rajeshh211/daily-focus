const { test } = require("node:test");
const assert = require("node:assert/strict");

const { createApp } = require("../index");
const { createRateLimiter } = require("../guards");

const EXT = "chrome-extension://abcdefghijklmnop";

// Starts the real express app on a free port with a fake model.
async function start(options) {
  const app = createApp(options);
  const server = await new Promise(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } };
}

function post(url, body, headers = {}) {
  return fetch(`${url}/ai-task`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

const okTask = { title: "T", due: null, priority: 0, remind: null, repeat: null };

test("requests from a web page origin are rejected", async () => {
  const s = await start({ createTask: async () => ({ success: true, task: okTask }) });
  try {
    const res = await post(s.url, { instruction: "x" }, { Origin: "https://evil.example" });
    assert.equal(res.status, 403);
  } finally { s.close(); }
});

test("the extension origin and requests with no origin are allowed", async () => {
  const s = await start({ createTask: async () => ({ success: true, task: okTask }) });
  try {
    assert.equal((await post(s.url, { instruction: "x" }, { Origin: EXT })).status, 200);
    assert.equal((await post(s.url, { instruction: "x" })).status, 200);
  } finally { s.close(); }
});

test("the popup's date is passed to the task creator", async () => {
  const seen = [];
  const s = await start({
    createTask: async (instruction, opts) => { seen.push(opts.today); return { success: true, task: okTask }; }
  });
  try {
    await post(s.url, { instruction: "x", today: "2031-05-06" });
    assert.deepEqual(seen, ["2031-05-06"]);
  } finally { s.close(); }
});

test("an empty instruction is a 400", async () => {
  const s = await start({ createTask: async () => ({ success: true, task: okTask }) });
  try {
    assert.equal((await post(s.url, { instruction: "  " })).status, 400);
  } finally { s.close(); }
});

test("a timeout result is a 504", async () => {
  const s = await start({
    createTask: async () => ({ success: false, error: "slow", code: "timeout", attempts: 1 })
  });
  try {
    assert.equal((await post(s.url, { instruction: "x" })).status, 504);
  } finally { s.close(); }
});

test("the rate limit returns 429 after the limit", async () => {
  const s = await start({
    rateLimitPerMin: 2,
    createTask: async () => ({ success: true, task: okTask })
  });
  try {
    assert.equal((await post(s.url, { instruction: "x" })).status, 200);
    assert.equal((await post(s.url, { instruction: "x" })).status, 200);
    const third = await post(s.url, { instruction: "x" });
    assert.equal(third.status, 429);
    assert.ok(third.headers.get("retry-after"));
  } finally { s.close(); }
});

test("the rate limit window resets", () => {
  let t = 0;
  const limit = createRateLimiter({ max: 1, windowMs: 1000, now: () => t });
  const res = { set() {}, status() { return this; }, json() { return this; } };
  let passed = 0;

  limit({}, res, () => passed++);
  limit({}, res, () => passed++); // blocked
  t = 1000;
  limit({}, res, () => passed++); // new window

  assert.equal(passed, 2);
});

test("the upstream call is aborted when the client disconnects", async () => {
  let notifyAborted;
  const aborted = new Promise(resolve => { notifyAborted = resolve; });

  const s = await start({
    createTask: (instruction, opts) => new Promise(resolve => {
      opts.signal.addEventListener("abort", () => {
        notifyAborted(true);
        resolve({ success: false, error: "Request cancelled.", code: "aborted" });
      });
    })
  });

  try {
    const controller = new AbortController();
    const res = await fetch(`${s.url}/ai-task/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "x" }),
      signal: controller.signal
    });
    assert.equal(res.status, 200); // headers are flushed straight away
    controller.abort();

    const result = await Promise.race([
      aborted,
      new Promise(resolve => setTimeout(() => resolve("not aborted"), 2000))
    ]);
    assert.equal(result, true);
  } finally { s.close(); }
});
