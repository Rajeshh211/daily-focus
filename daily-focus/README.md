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
