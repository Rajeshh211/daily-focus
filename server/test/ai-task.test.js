const { test } = require("node:test");
const assert = require("node:assert/strict");

const { createTaskWithRetry, checkTask, parseSseLine } = require("../ai-task");

const validTask = {
  title: "Review dashboard",
  due: "2026-12-20",
  priority: 2,
  remind: "15:00",
  repeat: null
};

// Fake model: returns the given replies in order, streaming each in two pieces.
function fakeModel(replies) {
  let call = 0;
  return async (prompt, onText) => {
    const reply = replies[call++];
    if (reply instanceof Error) throw reply;
    const half = Math.ceil(reply.length / 2);
    onText(reply.slice(0, half));
    onText(reply.slice(half));
    return reply;
  };
}

test("checkTask accepts a valid task", () => {
  assert.deepEqual(checkTask(validTask), []);
});

test("checkTask rejects an invalid priority", () => {
  const errors = checkTask({ ...validTask, priority: 5 });
  assert.ok(errors.length > 0);
});

test("checkTask rejects a date that does not exist", () => {
  assert.deepEqual(checkTask({ ...validTask, due: "2026-02-30" }),
    ["due must be a real calendar date"]);
});

test("checkTask rejects a reminder without a due date", () => {
  assert.deepEqual(checkTask({ ...validTask, due: null }),
    ["reminders and repeating tasks require a due date"]);
});

test("checkTask rejects an empty title", () => {
  const errors = checkTask({ ...validTask, title: "   " });
  assert.ok(errors.length > 0);
});

test("parseSseLine returns the text of a data line", () => {
  const line = 'data: {"candidates":[{"content":{"parts":[{"text":"{\\"a\\":1}"}]}}]}';
  assert.equal(parseSseLine(line), '{"a":1}');
});

test("parseSseLine ignores blank and non-data lines", () => {
  assert.equal(parseSseLine(""), "");
  assert.equal(parseSseLine("event: message"), "");
});

test("a valid first reply succeeds in one attempt and streams its text", async () => {
  const events = [];
  const result = await createTaskWithRetry("Review dashboard tomorrow", {
    ask: fakeModel([JSON.stringify(validTask)]),
    onEvent: e => events.push(e)
  });

  assert.equal(result.success, true);
  assert.equal(result.attempts, 1);
  assert.deepEqual(result.task, validTask);
  assert.deepEqual(events.filter(e => e.type === "chunk").map(e => e.text).join(""),
    JSON.stringify(validTask));
});

test("an invalid reply is retried and the error is passed back to the model", async () => {
  const prompts = [];
  const events = [];
  const ask = async (prompt, onText) => {
    prompts.push(prompt);
    const reply = prompts.length === 1
      ? '{"title":"Test","priority":5}'
      : JSON.stringify(validTask);
    onText(reply);
    return reply;
  };

  const result = await createTaskWithRetry("Review dashboard", {
    ask,
    onEvent: e => events.push(e)
  });

  assert.equal(result.success, true);
  assert.equal(result.attempts, 2);
  assert.match(prompts[1], /Validation errors:/);
  const failure = events.find(e => e.type === "validation");
  assert.equal(failure.attempt, 1);
  assert.ok(failure.errors.length > 0);
});

test("invalid JSON is reported as a validation error and retried", async () => {
  const result = await createTaskWithRetry("Review dashboard", {
    ask: fakeModel(["not json", JSON.stringify(validTask)])
  });

  assert.equal(result.success, true);
  assert.equal(result.attempts, 2);
});

test("two invalid replies in a row fail the request (one retry only)", async () => {
  const bad = JSON.stringify({ title: "x" });
  let calls = 0;
  const ask = async (prompt, onText) => {
    calls++;
    onText(bad);
    return bad;
  };

  const result = await createTaskWithRetry("Review dashboard", { ask });

  assert.equal(result.success, false);
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
  assert.match(result.error, /failed after 2 attempts/);
});

test("the validation event says whether another attempt will follow", async () => {
  const bad = JSON.stringify({ title: "x" });
  const events = [];
  await createTaskWithRetry("Review dashboard", {
    ask: fakeModel([bad, bad]),
    onEvent: e => events.push(e)
  });

  const failures = events.filter(e => e.type === "validation");
  assert.deepEqual(failures.map(e => e.willRetry), [true, false]);
});

test("an API error stops the request without retrying", async () => {
  const result = await createTaskWithRetry("Review dashboard", {
    ask: fakeModel([new Error("quota exceeded")])
  });

  assert.equal(result.success, false);
  assert.equal(result.error, "quota exceeded");
  assert.equal(result.attempts, 1);
});
