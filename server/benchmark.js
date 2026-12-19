const { performance } = require("node:perf_hooks");
const { checkTask } = require("./ai-task");
require("dotenv").config({ quiet: true });

const models = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite"
];

const instructions = [
  "Remind me to review my Power BI dashboard tomorrow at 3 PM, high priority",
  "Schedule a team meeting next Monday at 10 AM",
  "Remind me to drink water every day at 9 AM",
  "Complete my SQL report on December 25, medium priority",
  "Review my monthly expenses next week"
];

const schema = require("./task-schema.json");
const pricing = require("./pricing.json");

// Flash can think for a long time before it answers, so the limit is generous.
const TIMEOUT_MS = 180000;

async function test(model, instruction) {
  const start = performance.now();

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
  	method: "POST",
  	signal: AbortSignal.timeout(TIMEOUT_MS),
  	headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `
Convert this instruction into a Daily Focus task:
${JSON.stringify(instruction)}

Today's date: 2026-12-19.

Return ONLY JSON matching this schema:
${JSON.stringify(schema)}

Priority: 0=low, 1=medium, 2=high.
Resolve relative dates.
Use null for unspecified reminders and recurrence.
Default priority is 0.
Default due date is today.
`
            }]
          }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      }
    );

    const data = await response.json();
    const latency = Math.round(performance.now() - start);

    if (!response.ok) {
      return {
        model,
        instruction,
        success: false,
        validJson: false,
        latency,
        costUsd: null,
        error: data.error?.message || `HTTP ${response.status}`
      };
    }

    const raw = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("");

    if (!raw) throw new Error("Empty response");

    let task = null;
    let validJson = true;
    try {
      task = JSON.parse(raw);
    } catch {
      validJson = false;
    }

    const errors = validJson ? checkTask(task) : ["Invalid JSON"];
    const inputTokens = data.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = data.usageMetadata?.candidatesTokenCount ?? 0;

    return {
      model,
      instruction,
      success: validJson && errors.length === 0,
      validJson,
      latency,
      inputTokens,
      outputTokens,
      costUsd: costFor(model, inputTokens, outputTokens),
      errors: errors.join("; ")
    };

  } catch (error) {
    return {
      model,
      instruction,
      success: false,
      validJson: false,
      latency: Math.round(performance.now() - start),
      costUsd: null,
      error: error.message
    };
  }
}

// Cost in USD from the rates in pricing.json, or null when a rate is unset.
function costFor(model, inputTokens, outputTokens) {
  const rate = pricing[model];
  if (!rate || rate.inputPerMillion == null || rate.outputPerMillion == null) {
    return null;
  }
  return (inputTokens * rate.inputPerMillion +
          outputTokens * rate.outputPerMillion) / 1_000_000;
}

function money(value) {
  return value == null ? "Not set" : `$${value.toFixed(6)}`;
}

function summarise(results, model) {
  const rows = results.filter(r => r.model === model);
  const ok = rows.filter(r => r.success).length;
  const validJson = rows.filter(r => r.validJson).length;
  const avgLatency = Math.round(
    rows.reduce((sum, r) => sum + r.latency, 0) / rows.length
  );
  const costs = rows.map(r => r.costUsd);
  const cost = costs.every(c => c != null)
    ? costs.reduce((a, b) => a + b, 0)
    : null;
  return { model, requests: rows.length, ok, validJson, avgLatency, cost };
}

(async () => {
  const results = [];

  for (const model of models) {
    for (const instruction of instructions) {
      console.log(`Testing ${model}: ${instruction}`);
      results.push(await test(model, instruction));
    }
  }

  console.table(results.map(r => ({
    Model: r.model,
    Success: r.success,
    "Valid JSON": r.validJson,
    "Latency (ms)": r.latency,
    "Input tokens": r.inputTokens ?? "N/A",
    "Output tokens": r.outputTokens ?? "N/A",
    "Cost (USD)": money(r.costUsd)
  })));

  const summaries = models.map(m => summarise(results, m));
  const lines = [
    "| Metric | " + models.join(" | ") + " |",
    "|---|" + models.map(() => "---").join("|") + "|",
    "| Requests | " + summaries.map(s => s.requests).join(" | ") + " |",
    "| Successful responses | " + summaries.map(s => `${s.ok}/${s.requests}`).join(" | ") + " |",
    "| Valid JSON | " + summaries.map(s => `${s.validJson}/${s.requests}`).join(" | ") + " |",
    "| Average latency (ms) | " + summaries.map(s => s.avgLatency).join(" | ") + " |",
    "| Total cost (USD) | " + summaries.map(s => money(s.cost)).join(" | ") + " |"
  ];

  const fs = require("node:fs");
  fs.writeFileSync(
    "benchmark-results.json",
    JSON.stringify(results, null, 2)
  );
  fs.writeFileSync("benchmark-table.md", lines.join("\n") + "\n");

  console.log(lines.join("\n"));
  console.log("Results saved to benchmark-results.json and benchmark-table.md");
})();