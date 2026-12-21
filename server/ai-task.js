const Ajv = require("ajv");
require("dotenv").config({ quiet: true });

const schema = require("./task-schema.json");
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS) || 60000;
// Optional: also ask Gemini to enforce the schema (Ajv still validates).
const USE_RESPONSE_SCHEMA = process.env.GEMINI_USE_SCHEMA === "1";

// The brief says "retry once": one first try plus one retry.
// This counts VALIDATION attempts only. Transient API errors are separate.
const MAX_ATTEMPTS = 2;

// Transient API errors (rate limit / overloaded) get a short backoff.
const TRANSIENT_STATUSES = [429, 503];
const MAX_TRANSIENT_RETRIES = 2;
const BACKOFF_MS = 500;

class AiError extends Error {
  constructor(message, { code, status } = {}) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function isRealDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));

  return date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d;
}

// Fallback when the client sends no valid date: the server's own local date.
function serverToday() {
  return new Date().toLocaleDateString("en-CA");
}

function checkTask(task) {
  if (!validate(task)) {
    return validate.errors.map(e =>
      `${e.instancePath || "root"}: ${e.message}`
    );
  }

  const errors = [];

  if (!task.title.trim()) {
    errors.push("title must not be empty");
  }

  if (task.due !== null && !isRealDate(task.due)) {
    errors.push("due must be a real calendar date");
  }

  if ((task.remind || task.repeat) && !task.due) {
    errors.push("reminders and repeating tasks require a due date");
  }

  return errors;
}

// Returns the text carried by one Server-Sent Events "data:" line, or "".
function parseSseLine(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return "";

  const payload = JSON.parse(trimmed.slice(5));
  return payload.candidates?.[0]?.content?.parts
    ?.map(p => p.text || "").join("") ?? "";
}

function buildRequestBody(prompt, useSchema = USE_RESPONSE_SCHEMA) {
  const generationConfig = { responseMimeType: "application/json" };
  if (useSchema) generationConfig.responseJsonSchema = schema;

  return {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig
  };
}

// Streams the model reply. onText receives each piece as it arrives.
// opts.signal aborts the call (client left); opts.timeoutMs caps it.
async function askGemini(prompt, onText = () => {}, opts = {}) {
  const clientSignal = opts.signal;
  const timeoutSignal = AbortSignal.timeout(opts.timeoutMs || GEMINI_TIMEOUT_MS);
  const signal = clientSignal
    ? AbortSignal.any([clientSignal, timeoutSignal])
    : timeoutSignal;

  if (!process.env.GEMINI_API_KEY) {
    throw new AiError("GEMINI_API_KEY is not set on the server.", { code: "config" });
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify(buildRequestBody(prompt))
      }
    );

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new AiError(data.error?.message || `HTTP ${response.status}`, {
        status: response.status
      });
    }

    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";

    const handleLine = (line) => {
      const piece = parseSseLine(line);
      if (piece) {
        text += piece;
        onText(piece);
      }
    };

    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        handleLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
      }
    }

    buffer += decoder.decode();
    handleLine(buffer);

    if (!text) throw new Error("Gemini returned no text");

    return text;
  } catch (error) {
    if (timeoutSignal.aborted) {
      throw new AiError("The AI took too long to respond. Please try again.", {
        code: "timeout"
      });
    }
    if (clientSignal?.aborted) {
      throw new AiError("Request cancelled.", { code: "aborted" });
    }
    throw error;
  }
}

function sleep(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

// One model call. Retries 429/503 with a short backoff. This is separate
// from, and never counts toward, the validation retry-once rule.
async function askWithBackoff(ask, prompt, onText, { signal, backoffMs, emit }) {
  for (let retry = 0; ; retry++) {
    try {
      return await ask(prompt, onText, { signal });
    } catch (error) {
      const transient = TRANSIENT_STATUSES.includes(error.status);
      if (!transient || retry >= MAX_TRANSIENT_RETRIES || signal?.aborted) throw error;

      const delay = backoffMs * 2 ** retry;
      console.log(`API ${error.status}, retrying in ${delay} ms`);
      emit({ type: "busy", status: error.status, retryInMs: delay });

      await sleep(delay, signal);
      if (signal?.aborted) {
        throw new AiError("Request cancelled.", { code: "aborted" });
      }
    }
  }
}

async function createTaskWithRetry(instruction, options = {}) {
  const ask = options.ask || askGemini;
  const emit = options.onEvent || (() => {});

  const signal = options.signal;
  const backoffMs = options.backoffMs ?? BACKOFF_MS;

  // The popup sends its own local date; anything invalid falls back.
  const today = isRealDate(options.today) ? options.today : serverToday();

  let prompt = `
Convert this instruction into a Daily Focus task.

Instruction: ${JSON.stringify(instruction)}
Today's date: ${today}

Return ONLY JSON matching this schema:
${JSON.stringify(schema)}

Rules:
- priority: 0=low, 1=medium, 2=high
- due: YYYY-MM-DD or null
- remind: HH:MM or null
- repeat: daily, weekdays, weekly, monthly, or null
- Resolve relative dates using today's date.
- If no date is specified, use today's date.
- If no priority is specified, use 0.
- Do not invent reminders or recurrence.
`;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) {
      return { success: false, error: "Request cancelled.", code: "aborted", attempts: attempt - 1 };
    }

    console.log(`Attempt ${attempt}/${MAX_ATTEMPTS}`);
    emit({ type: "attempt", attempt });

    let raw;
    let task;
    let errors;

    try {
      raw = await askWithBackoff(
        ask,
        prompt,
        text => emit({ type: "chunk", attempt, text }),
        { signal, backoffMs, emit }
      );

      try {
        task = JSON.parse(raw);
        errors = checkTask(task);
      } catch (error) {
        errors = [`Invalid JSON: ${error.message}`];
      }

      if (errors.length === 0) {
        console.log("VALIDATION PASSED");
        console.log(JSON.stringify(task, null, 2));

        return { success: true, task, attempts: attempt };
      }

      console.log("VALIDATION FAILED:", errors);
      emit({ type: "validation", attempt, errors, willRetry: attempt < MAX_ATTEMPTS });

      prompt = `
Your previous response failed validation.

Original instruction: ${JSON.stringify(instruction)}
Today's date: ${today}
Required schema: ${JSON.stringify(schema)}

Previous response:
${raw}

Validation errors:
${errors.join("\n")}

Correct the response. Return ONLY valid JSON.
`;

    } catch (error) {
      console.error("API error:", error.message);

      return {
        success: false,
        error: error.message,
        ...(error.code && { code: error.code }),
        attempts: attempt
      };
    }
  }

  return {
    success: false,
    error: `JSON validation failed after ${MAX_ATTEMPTS} attempts`,
    attempts: MAX_ATTEMPTS
  };
}

if (require.main === module) {
  createTaskWithRetry(
    "Remind me to review my Power BI dashboard tomorrow at 3 PM, high priority"
  ).then(result => {
    console.log("Final result:", JSON.stringify(result, null, 2));
  });
}

module.exports = {
  createTaskWithRetry,
  checkTask,
  parseSseLine,
  askGemini,
  buildRequestBody,
  isRealDate,
  serverToday,
  AiError
};
