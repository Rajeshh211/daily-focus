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

app.post("/ai-task", async (req, res) => {
  const instruction = req.body?.instruction;

  if (typeof instruction !== "string" ||
      !instruction.trim() ||
      instruction.length > 2000) {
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