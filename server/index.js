const express = require("express");
require("dotenv").config({ quiet: true });

const { createTaskWithRetry } = require("./ai-task");
const { originGuard, createRateLimiter } = require("./guards");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "127.0.0.1";
const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN) || 20;

function isValidInstruction(instruction) {
  return typeof instruction === "string" &&
    instruction.trim() !== "" &&
    instruction.length <= 2000;
}

function createApp({
  createTask = createTaskWithRetry,
  rateLimitPerMin = RATE_LIMIT_PER_MIN
} = {}) {
  const app = express();
  const limit = createRateLimiter({ max: rateLimitPerMin });

  app.use(originGuard);
  app.use(express.json({ limit: "10kb" }));

  // Aborts when the client goes away before the response finished,
  // so we stop the upstream Gemini call too.
  function abortOnDisconnect(res) {
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) controller.abort();
    });
    return controller.signal;
  }

  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      message: "Daily Focus AI server is running"
    });
  });

  // Streams progress as Server-Sent Events: attempt, chunk, busy, validation, result.
  app.post("/ai-task/stream", limit, async (req, res) => {
    const instruction = req.body?.instruction;

    if (!isValidInstruction(instruction)) {
      return res.status(400).json({
        success: false,
        error: "Please provide a valid task instruction."
      });
    }

    const signal = abortOnDisconnect(res);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    });
    res.flushHeaders();

    const send = (event, data) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await createTask(instruction, {
        today: req.body?.today,
        signal,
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

  app.post("/ai-task", limit, async (req, res) => {
    const instruction = req.body?.instruction;

    if (!isValidInstruction(instruction)) {
      return res.status(400).json({
        success: false,
        error: "Please provide a valid task instruction."
      });
    }

    const signal = abortOnDisconnect(res);

    try {
      const result = await createTask(instruction, {
        today: req.body?.today,
        signal
      });

      const status = result.success ? 200 : result.code === "timeout" ? 504 : 422;
      res.status(status).json(result);
    } catch (error) {
      res.status(500).json({
        success: false,
        error: "Unable to process the AI request."
      });
    }
  });

  // Bad JSON etc.: short JSON error, no stack trace.
  app.use((err, req, res, next) => {
    res.status(err.status || 500).json({ success: false, error: "Bad request." });
  });

  return app;
}

if (require.main === module) {
  createApp().listen(PORT, HOST, () => {
    console.log(`Daily Focus AI server running at http://${HOST}:${PORT}`);
  });
}

module.exports = { createApp };
