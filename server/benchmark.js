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

async function test(model, instruction) {
  const start = performance.now();

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
  	method: "POST",
  	signal: AbortSignal.timeout(30000),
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
        latency,
        error: data.error?.message || `HTTP ${response.status}`
      };
    }

    const raw = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("");

    if (!raw) throw new Error("Empty response");

    const task = JSON.parse(raw);
    const errors = checkTask(task);

    return {
      model,
      instruction,
      success: errors.length === 0,
      latency,
      inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      errors: errors.join("; ")
    };

  } catch (error) {
    return {
      model,
      instruction,
      success: false,
      latency: Math.round(performance.now() - start),
      error: error.message
    };
  }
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
    "Latency (ms)": r.latency,
    "Input tokens": r.inputTokens ?? "N/A",
    "Output tokens": r.outputTokens ?? "N/A"
  })));

  const fs = require("node:fs");
  fs.writeFileSync(
    "benchmark-results.json",
    JSON.stringify(results, null, 2)
  );

  console.log("Results saved to benchmark-results.json");
})();