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
- **Private:** no account, no network access; see [PRIVACY.md](PRIVACY.md)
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
3. Click **Load unpacked** and select this `daily-focus` folder
4. Pin the extension from the puzzle-piece menu

## Sharing

Zip the contents of this folder (so `manifest.json` is at the zip root). Others can unzip and load it
as above. For one-click install, publish it to the Chrome Web Store; a draft listing is in
[STORE_LISTING.md](STORE_LISTING.md).

## Development

- `shared.js` holds the logic used by both the popup and the background worker.
- Logic tests: `node ../dev/test-shared.js`
- UI test page: serve the parent folder over http and open `dev/harness.html`.

---

## Assignment 2: AI-Powered Task Creation

### Overview
Integrated Google Gemini into Daily Focus to convert natural-language instructions into structured, validated task data.

### Features
- Optional AI Add Task button
- Gemini API integration through a local Node.js server
- Structured JSON output
- JSON Schema validation using Ajv
- Maximum 3 attempts for invalid responses
- Existing offline task creation remains available
- API key stored in server/.env and excluded from Git

### Architecture
User -> Chrome Extension -> Local Node.js Server -> Gemini API
-> JSON Validation -> Daily Focus Task Creation

### Model Comparison

Both models were tested using the same five task instructions.

| Metric | Gemini 3.5 Flash | Gemini 3.5 Flash-Lite |
|---|---|---|
| Requests | 5 | 5 |
| Successful responses | 0 | 5 |
| Valid JSON responses | Not measured | 5/5 |
| Average latency | 30 seconds (timeout) | 0.53 seconds |
| Input tokens | Unavailable | Approximately 239 |
| Output tokens | Unavailable | Approximately 56 |
| Cost | Not calculated | Not calculated |

### Findings
- Flash-Lite returned valid JSON for all five test instructions.
- Flash timed out on all five requests.
- Flash's JSON accuracy could not be evaluated because no responses were received.
- Flash-Lite was suitable for this small task-generation workload.
- Actual API costs were not calculated.

### Validation Testing
A separate simulation tested three attempts:
1. Missing required fields and invalid priority: Rejected.
2. Invalid priority: Rejected.
3. Valid JSON: Accepted.

This confirms the simulated validation-and-retry decision process.
Actual Gemini correction retries have not yet been independently verified.

### Running Locally
1. Open a terminal in the server folder.
2. Run npm install.
3. Create server/.env with GEMINI_API_KEY.
4. Run node index.js.
5. Load the daily-focus folder as an unpacked Chrome extension.
6. Enter a task and click AI Add.

The AI feature requires the local server to be running.

### Testing
- node test-retry.js
- node benchmark.js

Benchmark results are stored in server/benchmark-results.json.

### Known Limitations
- AI functionality requires internet access and a running local server.
- The local server is intended for development, not public deployment.
- Server-side request restrictions are not yet implemented.
- The Chrome extension trusts the server's validated response.
- API pricing and actual cost measurements are pending.
- Automatic retries are implemented but require further end-to-end failure testing.
