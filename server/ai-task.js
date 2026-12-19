const Ajv = require("ajv");
require("dotenv").config({ quiet: true });

const schema = require("./task-schema.json");
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

const MODEL = "gemini-3.5-flash-lite";
const MAX_ATTEMPTS = 3;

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

  if (task.due !== null) {
    const [y, m, d] = task.due.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));

    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d
    ) {
      errors.push("due must be a real calendar date");
    }
  }

  if ((task.remind || task.repeat) && !task.due) {
    errors.push("reminders and repeating tasks require a due date");
  }

  return errors;
}

async function askGemini(prompt) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{
          parts: [{ text: prompt }]
        }],
        generationConfig: {
          responseMimeType: "application/json"
        }
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || `HTTP ${response.status}`);
  }

  const text = data.candidates?.[0]?.content?.parts
    ?.map(p => p.text || "").join("");

  if (!text) throw new Error("Gemini returned no text");

  return text;
}

async function createTaskWithRetry(instruction) {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata"
  });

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
    console.log(`Attempt ${attempt}/${MAX_ATTEMPTS}`);

    let raw;
    let task;
    let errors;

    try {
      raw = await askGemini(prompt);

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
        attempts: attempt
      };
    }
  }

  return {
    success: false,
    error: "JSON validation failed after 3 attempts",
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

module.exports = { createTaskWithRetry, checkTask };
