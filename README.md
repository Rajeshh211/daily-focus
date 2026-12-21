# Daily Focus – To-Do & Task Tracker

A simple, private Chrome extension for planning your day.

## What it does

- **Just type it:** `Call bank tomorrow 3pm !high` sets the date, reminder and priority
- **Repeating tasks:** `Standup every weekday 9:30am`, `Gym every monday`, `Pay rent every month`
- **Tabs:** Today (with overdue), Upcoming, Anytime, Done
- **Progress:** a ring for today, "done this week", and a day streak
- **Reminders:** desktop notifications with **Mark done** / **Snooze 10 min**, plus an optional morning summary
- **Water reminders (optional):** Settings → 💧 Water reminders. Spreads 8 glasses between 9:00 and 18:00 (both adjustable), skips the nudge when you are ahead, and logs a glass with one click
- **Search:** click the magnifier or press `/`
- **Backup:** Settings → Back up tasks / Restore from backup
- **Private:** no account, no tracking, works fully offline. The optional ✨ AI Add button sends the typed text to a local server that calls Gemini; see [PRIVACY.md](daily-focus/PRIVACY.md)
- Light/dark mode follows your system; `Alt+Shift+T` opens the popup

## Words it understands

| You type | It sets |
|---|---|
| `today`, `tomorrow`, `friday`, `next week`, `in 3 days`, `25 dec` | the date |
| `3pm`, `9:30am`, `14:30` | a reminder |
| `every day`, `every weekday`, `every week`, `every month`, `every monday` | a repeat |
| `!high`, `!med` | the priority |
| `someday` | no date (goes to Anytime) |

Anything else stays in the task name. A task with no date word is due today.

## Install (developer mode)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select the `daily-focus` folder in this repository
4. Pin the extension from the puzzle-piece menu

## Sharing

Zip the contents of the `daily-focus` folder (so `manifest.json` is at the zip root). Others can unzip and load it
as above. For one-click install, publish it to the Chrome Web Store; a draft listing is in
[STORE_LISTING.md](daily-focus/STORE_LISTING.md).

## Development

- `daily-focus/shared.js` holds the logic used by both the popup and the background worker.
- Logic tests: run `node dev/test-shared.js` from the repository root.
- UI test page: serve the repository root over http and open `dev/harness.html`.

---

## Assignment 2: AI-Powered Task Creation

### Overview
Integrated Google Gemini into Daily Focus to convert natural-language instructions into structured, validated task data.

### Features
- Optional AI Add Task button
- Gemini API integration through a local Node.js server
- Streams the model reply to the popup while it arrives
- Structured JSON output
- JSON Schema validation using Ajv
- Retries once on an invalid response (2 attempts in total), sending the validation errors back to the model
- Existing offline task creation remains available
- API key stays on the server in `server/.env` (excluded from Git); the extension never sees it
- AI Add is optional: it is the only feature that sends text out (to `127.0.0.1:3000`, then on to Gemini). Plain Add works offline, and is also the fallback if AI Add fails
- The popup sends its own local date, so relative dates like "tomorrow" follow the user's time zone
- 60 s timeout on the Gemini call, stopped early if the popup closes
- 429/503 from Gemini are retried with a short backoff (separate from the validation retry)
- Only the extension may call the server (Origin check), with a simple rate limit

### Architecture
User -> Chrome Extension -> Local Node.js Server -> Gemini API
-> JSON Validation -> Daily Focus Task Creation

### Model Comparison

Both models were tested using the same five task instructions.

| Metric | Gemini 3.5 Flash | Gemini 3.5 Flash-Lite |
|---|---|---|
| Requests | 5 | 5 |
| Successful responses | 5/5 | 5/5 |
| Valid JSON responses | 5/5 | 5/5 |
| Average latency | 26.1 seconds (range 5.3 to 43.9 s) | 505 ms (range 464 to 552 ms) |
| Input tokens | 233 to 244 per request | 233 to 244 per request |
| Output tokens | 34 to 38 per request | 53 to 59 per request |
| Total cost (5 requests) | $0.001570 | $0.001060 |

Source: `server/benchmark-table.md` and `server/benchmark-results.json`, from one benchmark run with a 180-second timeout. Prices are in `server/pricing.json`, standard paid tier, per 1M tokens:
- Flash: $0.75 input, $3.75 output. The `gemini-3.5-flash` model is deprecated and routes to `gemini-3.6-flash`, so these are the rates it was billed at. From Jan 1, 2027 the rates rise to $1.50 and $7.50.
- Flash-Lite: $0.30 input, $2.50 output.

### Findings
- Both models returned valid JSON for all five test instructions.
- Flash was slow and variable (5 to 44 seconds). Its first run timed out at 30 seconds, so the limit is now 180 seconds.
- Flash-Lite was about 50 times faster on average and cost about $0.0002 per request, against about $0.0003 for Flash.

### Validation Testing
The server tests (`server/test/ai-task.test.js`) call the real `createTaskWithRetry` with a fake model that returns fixed replies:
1. Valid first reply: accepted in 1 attempt.
2. Invalid reply, then valid reply: retried once, and the validation errors are included in the second prompt.
3. Invalid JSON, then valid reply: treated as a validation error and retried once.
4. Two invalid replies in a row: rejected after 2 attempts, with no third request.
5. API error (for example, quota exceeded): stops at once, no retry.

Retries against the live Gemini API have not yet been independently verified.

### Running Locally
1. Open a terminal in the `server` folder.
2. Run `npm install`.
3. Copy `server/.env.example` to `server/.env` and set `GEMINI_API_KEY` (optional: `GEMINI_MODEL`, `PORT`).
4. Run `node index.js`.
5. Load the `daily-focus` folder as an unpacked Chrome extension.
6. Enter a task and click AI Add.

The AI feature requires the local server to be running.

### Testing
- `npm test` in the `server` folder runs the server tests (`node --test`) and the shared-logic checks.
- `node benchmark.js` in the `server` folder re-runs the model comparison (uses the Gemini API).

Benchmark results are stored in `server/benchmark-results.json`.

### Known Limitations
- AI functionality requires internet access and a running local server.
- The local server is intended for development, not public deployment.
- Request restrictions are basic: an Origin check (extension only) and one shared rate limit. This is not a substitute for real authentication.
- If you change `PORT`, also change the URL in `daily-focus/popup.js` and `host_permissions` in `daily-focus/manifest.json`.
- The Chrome extension trusts the server's validated response.
- Flash's price changes on Jan 1, 2027. Update `server/pricing.json` on that date.
- Automatic retries are implemented but require further end-to-end failure testing.
