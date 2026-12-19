// Background worker: toolbar badge + reminders. Everything is local; no network.
/* global DF, chrome, importScripts */
importScripts("shared.js");

function dueTime(t) {
  const [y, m, d] = t.due.split("-").map(Number);
  const [hh, mm] = t.remind.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}

async function getState() {
  const { tasks = [], stats = {} } = await chrome.storage.local.get(["tasks", "stats"]);
  return { tasks, stats };
}

async function updateBadge() {
  const { tasks } = await getState();
  const today = DF.todayStr();
  const count = tasks.filter((t) => !t.done && t.due && t.due <= today).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#5b5fe9" });
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
}

function notify(id, title, message, withButtons) {
  const opts = { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 1 };
  if (withButtons) {
    opts.buttons = [{ title: "Mark done" }, { title: "Snooze 10 min" }];
    opts.requireInteraction = true;
  }
  chrome.notifications.create(id, opts);
}

async function checkReminders() {
  const now = Date.now();
  const { tasks } = await getState();
  let changed = false;

  for (const t of tasks) {
    if (t.done || !t.due || !t.remind || t.notified) continue;
    const when = dueTime(t);
    if (when > now) continue;
    t.notified = true;
    changed = true;
    // Skip reminders that are more than a day stale (e.g. the browser was closed).
    if (now - when < 24 * 3600 * 1000) notify(`task:${t.id}`, "Task reminder", t.title, true);
  }
  if (changed) await chrome.storage.local.set({ tasks });

  // Morning summary
  const { settings = {} } = await chrome.storage.local.get("settings");
  if (settings.digest) {
    const today = DF.todayStr();
    const at = settings.digestTime || "08:30";
    if (settings.lastDigest !== today && DF.hhmm(new Date()) >= at) {
      const n = tasks.filter((t) => !t.done && t.due && t.due <= today).length;
      await chrome.storage.local.set({ settings: { ...settings, lastDigest: today } });
      if (n > 0) notify("digest", "Your day at a glance", `You have ${n} task${n === 1 ? "" : "s"} to focus on today.`, false);
    }
  }
}

async function checkWater() {
  const { settings = {}, water } = await chrome.storage.local.get(["settings", "water"]);
  const r = DF.waterCheck(settings.water, water, new Date());
  if (!r.changed) return;
  await chrome.storage.local.set({ water: r.water });
  if (r.notify) {
    chrome.notifications.create("water", {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "💧 Time for a glass of water",
      message: `${r.water.count} of ${settings.water.goal} glasses so far today.`,
      buttons: [{ title: "I drank it" }, { title: "Later" }],
      priority: 0,
    });
  }
}

function setupAlarms() {
  chrome.alarms.create("tick", { periodInMinutes: 1 });
  const next = new Date();
  next.setHours(24, 0, 5, 0);
  chrome.alarms.create("midnight", { when: next.getTime() });
}

chrome.runtime.onInstalled.addListener(() => { setupAlarms(); updateBadge(); });
chrome.runtime.onStartup.addListener(() => { setupAlarms(); updateBadge(); checkReminders(); });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "tick") { checkReminders(); checkWater(); }
  if (a.name === "midnight") { updateBadge(); setupAlarms(); }
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.tasks) updateBadge();
});

chrome.notifications.onButtonClicked.addListener(async (id, btn) => {
  if (id === "water") {
    if (btn === 0) {
      const { water } = await chrome.storage.local.get("water");
      const w = { ...DF.waterToday(water, DF.todayStr()) };
      w.count++;
      await chrome.storage.local.set({ water: w });
    }
    chrome.notifications.clear(id);
    return;
  }
  if (!id.startsWith("task:")) return;
  const state = await getState();
  const t = state.tasks.find((x) => x.id === id.slice(5));
  if (t) {
    if (btn === 0) {
      DF.setDone(state, t.id, true); // also creates the next one for repeating tasks
    } else {
      const s = new Date(Date.now() + 10 * 60 * 1000);
      t.due = DF.fmt(s);
      t.remind = DF.hhmm(s);
      t.notified = false;
    }
    await chrome.storage.local.set({ tasks: state.tasks, stats: state.stats });
  }
  chrome.notifications.clear(id);
});
chrome.notifications.onClicked.addListener((id) => chrome.notifications.clear(id));
