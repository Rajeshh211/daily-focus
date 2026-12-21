# Chrome Web Store listing (draft)

**Name:** Daily Focus – To-Do & Task Tracker

**Short description (132 characters max):**
A simple, private to-do list for your day. Type "Pay rent tomorrow 9am" to set dates, reminders and repeating tasks.

**Category:** Productivity → Workflow & Planning

**Detailed description:**

Daily Focus is a to-do list that stays out of your way. Click the icon, type what you need to do, press Enter.

Just type it
- "Call bank tomorrow 3pm !high" sets the date, the reminder and the priority.
- "Standup every weekday 9:30am" creates a repeating task.
- "Learn guitar someday" parks an idea without a date.

See your day
- Today, Upcoming, Anytime and Done tabs.
- A progress ring for today, and a count of what you finished this week.
- A badge on the toolbar icon with the number of tasks due today.

Never forget
- Desktop reminders with "Mark done" and "Snooze 10 min".
- Optional morning summary.

Stay hydrated
- Optional water reminders spread across your working hours, with a one-click "I drank it".

Private by design
- No account. No sign-up. No tracking.
- Your tasks are stored only in your browser. Text is sent out only if you use the optional AI Add button, and then only to a server on your own computer.
- Back up and restore your tasks with one click.

**Single purpose:** A personal to-do list and reminder tool.

**Permission justifications:**
- storage – saves the user's tasks and settings locally.
- alarms – checks for due reminders once a minute and refreshes the badge at midnight.
- notifications – shows task reminders and the optional morning summary.
- Host access to http://127.0.0.1:3000 – lets the optional AI Add button reach a server the user runs on their own computer.

**Data usage:** The developer collects no user data. If the user clicks the optional AI Add button, the text they typed is sent to a local server they run, which forwards it to the Google Gemini API; see PRIVACY.md.

**Still needed before publishing:** screenshots (1280×800), a 440×280 promo tile, and a developer account.
