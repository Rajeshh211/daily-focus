const express = require("express");
require("dotenv").config({ quiet: true });

const { createTaskWithRetry } = require("./ai-task");

const app = express();

app.use(express.json({ limit: "10kb" }));

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    message: "Daily Focus AI server is running"
  });
});

function isValidInstruction(instruction) {
  return typeof instruction === "string" &&
    instruction.trim() !== "" &&
    instruction.length <= 2000;
}

// Streams progress as Server-Sent Events: attempt, chunk, validation, result.
app.post("/ai-task/stream", async (req, res) => {
  const instruction = req.body?.instruction;

  if (!isValidInstruction(instruction)) {
    return res.status(400).json({
      success: false,
      error: "Please provide a valid task instruction."
    });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive"
  });

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await createTaskWithRetry(instruction, {
      onEvent: event => send(event.type, event)
    });
    send("result", result);
  } catch (error) {
    send("result", {
      success: false,
      error: "Unable to process the AI request."
    });
  }

  res.end();
});

app.post("/ai-task", async (req, res) => {
  const instruction = req.body?.instruction;

  if (!isValidInstruction(instruction)) {
    return res.status(400).json({
      success: false,
      error: "Please provide a valid task instruction."
    });
  }

  try {
    const result = await createTaskWithRetry(instruction);

    res.status(result.success ? 200 : 422).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: "Unable to process the AI request."
    });
  }
});

app.listen(3000, "127.0.0.1", () => {
  console.log("Daily Focus AI server running at http://127.0.0.1:3000");
});