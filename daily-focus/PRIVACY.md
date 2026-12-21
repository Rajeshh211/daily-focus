# Daily Focus – Privacy

Daily Focus has no account, analytics or advertising, and the developer collects nothing. Your tasks stay in your browser. The only time any text leaves the extension is when you choose the optional **✨ AI Add** button (see below).

- **Where your tasks live:** only in this browser on this computer (Chrome's local extension storage).
- **Network, normal use:** plain **Add**, reminders, search and everything else make no network requests.
- **Network, optional AI Add:** only when you click **✨ AI Add**, the text in the task box and today's date are sent to a small server you run on your own computer (`http://127.0.0.1:3000`). That server forwards them to Google's Gemini API to turn the text into a task. Nothing is sent in the background, and nothing is sent if you never use AI Add or never start the server. The Gemini API key is stored only on that server (in `server/.env`), never in the extension. Google processes the text under its own Gemini API terms; whether it may be used to improve Google's products depends on your Gemini API plan, so check Google's current terms.
- **Permissions and why:**
  - `storage` – save your tasks and settings in the browser.
  - `alarms` – check once a minute whether a reminder is due, and refresh the badge at midnight.
  - `notifications` – show task reminders, the morning summary and water reminders.
  - Host access to `http://127.0.0.1:3000/*` – lets the optional AI Add button talk to your local server. No other site is contacted by the extension.
- **Backups:** "Back up tasks" downloads a file to your computer. It goes nowhere else unless you share it.
- **Removing your data:** uninstall the extension, or use "Clear completed" and delete tasks. Uninstalling removes everything.
