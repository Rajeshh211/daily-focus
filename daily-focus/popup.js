"use strict";
/* global DF, chrome */

const PRIORITIES = ["Normal", "Medium", "High"];
const REPEAT_ORDER = [null, "daily", "weekdays", "weekly", "monthly"];
const $ = (id) => document.getElementById(id);

let tasks = [];
let stats = {};
let settings = { digest: false, digestTime: "08:30", water: { ...DF.WATER_DEFAULT } };
let water = null;
let waterPromoSeen = false;
let view = "today";
let query = "";
let newPrio = 0;
let lastDeleted = null;
let toastTimer = null;
let pickerTaskId = null;

/* ---------- labels ---------- */
function timeLabel(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
function dueLabel(due) {
  if (!due) return "No date";
  const t = DF.todayStr();
  if (due === t) return "Today";
  if (due === DF.addDays(1)) return "Tomorrow";
  if (due === DF.addDays(-1)) return "Yesterday";
  const d = DF.parse(due);
  const opts = { weekday: "short", month: "short", day: "numeric" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString(undefined, opts);
}
function dueFromChoice(c) {
  return { today: DF.todayStr(), tomorrow: DF.addDays(1), week: DF.addDays(7), none: null }[c];
}

/* ---------- storage ---------- */
async function load() {
  const data = await chrome.storage.local.get(["tasks", "stats", "lastView", "settings", "onboarded", "water", "waterPromoSeen"]);
  waterPromoSeen = !!data.waterPromoSeen;
  water = DF.waterToday(data.water, DF.todayStr());
  tasks = Array.isArray(data.tasks) ? data.tasks : [];
  stats = data.stats || {};
  if (data.settings) settings = { ...settings, ...data.settings, water: { ...DF.WATER_DEFAULT, ...data.settings.water } };
  if (data.lastView) view = data.lastView;
  return data;
}
function save() { return chrome.storage.local.set({ tasks, stats }); }
async function mutate(fn) { fn(); await save(); render(); }

/* ---------- water ---------- */
const DROP_SVG = '<svg viewBox="0 0 16 20" aria-hidden="true"><path d="M8 1.5C8 1.5 2 8.4 2 12.6a6 6 0 0 0 12 0C14 8.4 8 1.5 8 1.5z"/></svg>';
function renderWater(popIndex) {
  const cfg = settings.water;
  $("water").hidden = !cfg.on;
  $("waterPromo").hidden = cfg.on || waterPromoSeen;
  if (!cfg.on) return;
  water = DF.waterToday(water, DF.todayStr());
  const drops = [];
  const shown = Math.max(cfg.goal, water.count);
  for (let i = 0; i < shown; i++) {
    const b = document.createElement("button");
    const full = i < water.count;
    b.className = "drop" + (full ? " full" : "") + (i === popIndex ? " pop" : "");
    b.innerHTML = DROP_SVG;
    b.title = full ? "Remove a glass" : "I drank a glass";
    b.setAttribute("aria-label", b.title);
    b.onclick = () => setWater(water.count + (full ? -1 : 1));
    drops.push(b);
  }
  $("drops").replaceChildren(...drops);
  const reached = water.count >= cfg.goal;
  $("water").classList.toggle("goal", reached);
  let text = `${water.count} of ${cfg.goal} glasses`;
  if (reached) text = "Goal reached. Well done! 🎉";
  else {
    const next = DF.waterNext(cfg, new Date());
    if (next) text += ` · next at ${timeLabel(next)}`;
  }
  $("waterText").textContent = text;
}
function setWater(count) {
  const grew = count > water.count;
  water = { ...water, count: Math.max(0, count) };
  chrome.storage.local.set({ water });
  renderWater(grew ? count - 1 : -1);
}

/* ---------- which tasks to show ---------- */
function inView(t) {
  const today = DF.todayStr();
  if (query) return t.title.toLowerCase().includes(query);
  if (view === "done") return t.done;
  if (t.done) return false;
  if (view === "today") return t.due && t.due <= today;
  if (view === "upcoming") return t.due && t.due > today;
  return !t.due; // anytime
}
function sortTasks(a, b) {
  if (query && a.done !== b.done) return a.done ? 1 : -1;
  if (view === "done" && !query) return (b.completedAt || 0) - (a.completedAt || 0);
  return (a.due || "9999").localeCompare(b.due || "9999") || b.priority - a.priority ||
    (a.remind || "99").localeCompare(b.remind || "99") || a.created - b.created;
}

/* ---------- render ---------- */
function render() {
  const today = DF.todayStr();

  // header
  const h = new Date().getHours();
  $("greeting").textContent = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  let line = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const week = DF.weekCount(stats, today);
  const streak = DF.streak(stats, today);
  if (week > 0) line += ` · ${week} done this week`;
  if (streak >= 2) line += ` · 🔥 ${streak}-day streak`;
  $("dateLine").textContent = line;

  // progress ring: today's plan = open tasks due by today + tasks completed today
  const doneToday = stats[today] || 0;
  const openToday = tasks.filter((t) => !t.done && t.due && t.due <= today).length;
  const total = doneToday + openToday;
  $("ringFg").style.strokeDashoffset = String(113.1 * (1 - (total ? doneToday / total : 0)));
  $("ringText").textContent = `${doneToday}/${total}`;
  document.querySelector(".ring").classList.toggle("complete", total > 0 && openToday === 0);

  // tab counts
  const open = tasks.filter((t) => !t.done);
  const setCount = (id, n) => ($(id).textContent = n ? String(n) : "");
  setCount("cToday", openToday);
  setCount("cUpcoming", open.filter((t) => t.due && t.due > today).length);
  setCount("cAnytime", open.filter((t) => !t.due).length);
  setCount("cDone", tasks.filter((t) => t.done).length);

  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", !query && b.dataset.view === view));
  document.querySelector(".tabs").classList.toggle("searching", !!query);
  $("clearDone").hidden = !(view === "done" && !query && tasks.some((t) => t.done));

  // list
  const list = $("list");
  list.replaceChildren();
  const items = tasks.filter(inView).sort(sortTasks);
  $("empty").hidden = items.length > 0;
  if (!items.length) renderEmpty(total, openToday);

  const label = (text, cls) => {
    const g = document.createElement("li");
    g.className = "group-label" + (cls ? " " + cls : "");
    g.textContent = text;
    list.appendChild(g);
  };
  let lastGroup = null;
  for (const t of items) {
    let group = null;
    if (!query && view === "today") group = t.due < today ? "Overdue" : "Today";
    if (!query && view === "upcoming") group = dueLabel(t.due);
    const hasOverdue = view === "today" && items[0].due < today;
    if (group && group !== lastGroup && (view !== "today" || hasOverdue)) {
      label(group, group === "Overdue" ? "overdue" : "");
    }
    lastGroup = group;
    list.appendChild(taskEl(t, today));
  }
}

function renderEmpty(total, openToday) {
  const msgs = query
    ? ["🔍", "No matching tasks", "Try a different word."]
    : {
        today: total > 0 && openToday === 0
          ? ["🎉", "All done for today", "Nice work. Enjoy the rest of your day."]
          : ["☀️", "Nothing planned for today", "Type a task above and press Enter."],
        upcoming: ["🗓️", "Nothing coming up", "Tasks with a future date show up here."],
        anytime: ["📥", "No undated tasks", "Add “someday” to a task to park it here."],
        done: ["✅", "Nothing completed yet", "Finished tasks will appear here."],
      }[view];
  const e = $("empty");
  const big = document.createElement("div"); big.className = "big"; big.textContent = msgs[0];
  const b = document.createElement("b"); b.textContent = msgs[1];
  const p = document.createElement("span"); p.textContent = msgs[2];
  e.replaceChildren(big, b, p);
}

function taskEl(t, today) {
  const li = document.createElement("li");
  li.className = `task p${t.priority}${t.done ? " done" : ""}`;

  const check = document.createElement("button");
  check.className = "check";
  check.title = t.done ? "Mark as not done" : "Mark as done";
  check.setAttribute("aria-label", check.title);
  check.onclick = () => toggle(t.id);

  const body = document.createElement("div");
  body.className = "body";
  const title = document.createElement("span");
  title.className = "title";
  title.textContent = t.title;
  title.title = "Double-click to edit";
  title.ondblclick = () => startEdit(t.id, title);

  const meta = document.createElement("div");
  meta.className = "meta";
  const due = document.createElement("button");
  due.className = "due" + (t.due && !t.done ? (t.due < today ? " overdue" : t.due === today ? " today" : "") : "");
  due.textContent = dueLabel(t.due);
  due.title = "Change date";
  due.onclick = () => openPicker("datePicker", t.id, t.due || today);
  meta.appendChild(due);
  if (t.remind && !t.done) {
    const r = document.createElement("button");
    r.textContent = "🔔 " + timeLabel(t.remind);
    r.title = "Change reminder time";
    r.onclick = () => openPicker("timePicker", t.id, t.remind);
    meta.appendChild(r);
  }
  if (t.repeat) {
    const r = document.createElement("span");
    r.textContent = "🔁 " + DF.REPEATS[t.repeat];
    meta.appendChild(r);
  }
  if (t.priority > 0) {
    const p = document.createElement("span");
    p.className = `prio-tag p${t.priority}`;
    p.textContent = PRIORITIES[t.priority];
    meta.appendChild(p);
  }
  body.append(title, meta);
  li.append(check, body);

  if (!t.done) {
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      iconBtn("🔔", t.remind ? "Change reminder" : "Remind me", () => openPicker("timePicker", t.id, t.remind || "09:00")),
      iconBtn("🔁", "Repeat: " + (t.repeat ? DF.REPEATS[t.repeat] : "off") + " (click to change)", () => cycleRepeat(t.id)),
      iconBtn("⚑", "Priority: " + PRIORITIES[t.priority] + " (click to change)", () => cyclePriority(t.id)),
      iconBtn("✎", "Edit", () => startEdit(t.id, title)),
    );
    const del = iconBtn("✕", "Delete", () => remove(t.id));
    del.classList.add("del");
    actions.append(del);
    li.append(actions);
  } else {
    const actions = document.createElement("div");
    actions.className = "actions";
    const del = iconBtn("✕", "Delete", () => remove(t.id));
    del.classList.add("del");
    actions.append(del);
    li.append(actions);
  }
  return li;
}
function iconBtn(txt, label, fn) {
  const b = document.createElement("button");
  b.className = "icon-btn";
  b.textContent = txt;
  b.title = label;
  b.setAttribute("aria-label", label);
  b.onclick = fn;
  return b;
}

/* ---------- actions ---------- */
function find(id) { return tasks.find((x) => x.id === id); }

function addTask({ title, due, priority, remind, repeat }) {
  if ((remind || repeat) && !due) due = DF.todayStr(); // reminders and repeats need a date
  due = DF.alignDue(due, repeat);
  return mutate(() => tasks.push({
    id: DF.uid(), title, done: false, priority, due, remind: remind || null, repeat: repeat || null,
    notified: false, created: Date.now(), completedAt: null,
  }));
}
function toggle(id) {
  const t = find(id);
  const willRepeat = !t.done && t.repeat && t.due;
  const state = { tasks, stats };
  DF.setDone(state, id, !t.done);
  stats = state.stats;
  save().then(() => {
    render();
    if (willRepeat) {
      const next = find(t.spawnedId);
      lastDeleted = null;
      if (next) showToast(`Done. Next one: ${dueLabel(next.due)}`);
    }
  });
}
function cyclePriority(id) {
  return mutate(() => { const t = find(id); t.priority = (t.priority + 1) % 3; });
}
function cycleRepeat(id) {
  const t = find(id);
  const next = REPEAT_ORDER[(REPEAT_ORDER.indexOf(t.repeat || null) + 1) % REPEAT_ORDER.length];
  mutate(() => {
    t.repeat = next;
    if (next && !t.due) t.due = DF.todayStr();
    t.due = DF.alignDue(t.due, next);
  }).then(() => { lastDeleted = null; showToast(next ? `Repeats: ${DF.REPEATS[next]}` : "Repeat turned off"); });
}
function remove(id) {
  const idx = tasks.findIndex((x) => x.id === id);
  const task = tasks[idx];
  mutate(() => tasks.splice(idx, 1)).then(() => { lastDeleted = { task, idx }; showToast("Task deleted"); });
}
function startEdit(id, titleEl) {
  const t = find(id);
  const input = document.createElement("input");
  input.className = "edit";
  input.value = t.title;
  input.maxLength = 200;
  titleEl.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = (commit) => {
    if (finished) return;
    finished = true;
    const v = input.value.trim();
    if (commit && v && v !== t.title) mutate(() => (t.title = v));
    else render();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  };
  input.onblur = () => finish(true);
}
function openPicker(which, id, value) {
  pickerTaskId = id;
  const p = $(which);
  p.value = value;
  try { p.showPicker(); } catch { p.click(); }
}

/* ---------- toast ---------- */
function showToast(msg) {
  $("toastMsg").textContent = msg;
  $("toastUndo").hidden = !lastDeleted;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; lastDeleted = null; }, 5000);
}

/* ---------- smart typing ---------- */
// What will be added if the user presses Enter now.
function draft() {
  const p = DF.parseQuick($("newTitle").value);
  return {
    parsed: p,
    title: p.title,
    due: p.due !== undefined ? p.due : dueFromChoice($("newDue").value),
    remind: p.remind !== undefined ? p.remind : $("newRemind").value || null,
    repeat: p.repeat !== undefined ? p.repeat : $("newRepeat").value || null,
    priority: p.priority !== undefined ? p.priority : newPrio,
  };
}
function renderPreview() {
  const box = $("preview");
  const text = $("newTitle").value.trim();
  const { parsed: p } = draft();
  const pills = [];
  const pill = (txt, cls) => {
    const s = document.createElement("span");
    s.className = "pill" + (cls ? " " + cls : "");
    s.textContent = txt;
    pills.push(s);
  };
  if (text) {
    if (p.due !== undefined) pill("📅 " + dueLabel(p.due));
    if (p.remind !== undefined) pill("🔔 " + timeLabel(p.remind));
    if (p.repeat !== undefined) pill("🔁 " + DF.REPEATS[p.repeat]);
    if (p.priority !== undefined && p.priority > 0) pill("⚑ " + PRIORITIES[p.priority], "p" + p.priority);
  }
  if (pills.length) return box.replaceChildren(...pills);
  const hint = document.createElement("span");
  hint.className = "hint";
  hint.textContent = "Try: Call bank tomorrow 3pm !high";
  box.replaceChildren(hint);
}

/* ---------- backup ---------- */
function exportTasks() {
  const blob = new Blob([JSON.stringify({ app: "daily-focus", version: 2, tasks, stats }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `daily-focus-${DF.todayStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importTasks(file) {
  lastDeleted = null;
  try {
    const data = JSON.parse(await file.text());
    const incoming = Array.isArray(data) ? data : data.tasks;
    if (!Array.isArray(incoming)) throw new Error("bad format");
    const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
    const known = new Set(tasks.map((t) => t.id));
    let added = 0;
    for (const t of incoming) {
      if (!t || typeof t.title !== "string" || !t.title.trim() || known.has(t.id)) continue;
      const due = isDate(t.due) ? t.due : null;
      tasks.push({
        id: typeof t.id === "string" ? t.id : DF.uid(),
        title: t.title.trim().slice(0, 200),
        done: !!t.done,
        priority: [0, 1, 2].includes(t.priority) ? t.priority : 0,
        due,
        remind: due && /^\d{2}:\d{2}$/.test(t.remind || "") ? t.remind : null,
        repeat: due && DF.REPEATS[t.repeat] ? t.repeat : null,
        notified: !!t.notified,
        created: Number(t.created) || Date.now(),
        completedAt: t.done ? Number(t.completedAt) || Date.now() : null,
      });
      added++;
    }
    if (data.stats && typeof data.stats === "object" && !Object.keys(stats).length) {
      for (const [k, v] of Object.entries(data.stats)) if (isDate(k) && Number(v) > 0) stats[k] = Number(v);
    }
    await save();
    render();
    showToast(`Restored ${added} task${added === 1 ? "" : "s"}`);
  } catch {
    showToast("That file couldn't be read as a backup");
  }
}

/* ---------- wiring ---------- */
function setPrioButton() {
  const b = $("newPrio");
  b.className = `chip prio-${newPrio}`;
  b.textContent = PRIORITIES[newPrio];
}
function setExpanded(btn, panel, open) {
  panel.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
}
function setSearch(open) {
  $("searchBar").hidden = !open;
  $("searchBtn").classList.toggle("on", open);
  if (open) $("searchInput").focus();
  else { $("searchInput").value = ""; query = ""; render(); }
}
function showWelcome(firstRun) {
  document.body.classList.add("onboarding");
  $("welcome").hidden = false;
  $("welcomeGo").focus();
  $("welcomeGo").onclick = async () => {
    $("welcome").hidden = true;
    document.body.classList.remove("onboarding");
    await chrome.storage.local.set({ onboarded: true });
    if (firstRun && !tasks.length) {
      await addTask({ title: "👋 Click the circle to complete your first task", due: DF.todayStr(), priority: 0 });
    }
    $("newTitle").focus();
  };
}

document.addEventListener("DOMContentLoaded", async () => {
  const data = await load();

  // add box
  $("addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!$("newTitle").value.trim()) return;
    const d = draft();
    await addTask(d);
    // jump to where the new task landed so it is never "lost"
    const today = DF.todayStr();
    const landed = !d.due && !d.remind && !d.repeat ? "anytime" : (d.due || today) <= today ? "today" : "upcoming";
    if (query) setSearch(false);
    if (landed !== view) { view = landed; chrome.storage.local.set({ lastView: view }); }
    $("newDue").value = "today";
    $("newTitle").value = "";
    $("newRemind").value = "";
    $("newRepeat").value = "";
    newPrio = 0;
    setPrioButton();
    render();
    renderPreview();
    $("newTitle").focus();
  });
  // Assignment 2: AI-powered task creation (optional; plain Add works offline)
  const AI_URL = "http://127.0.0.1:3000/ai-task/stream";
  const AI_TIMEOUT_MS = 90000; // a bit above the server's 60 s Gemini timeout
  let aiMsgTimer = null;

  function showAiMessage(text, isError) {
    const box = $("aiMsg");
    box.textContent = text;
    box.classList.toggle("err", Boolean(isError));
    box.hidden = false;
    clearTimeout(aiMsgTimer);
    aiMsgTimer = setTimeout(() => { box.hidden = true; }, 8000);
  }

  // Reads the server's Server-Sent Events stream and returns the final result.
  async function readAiStream(instruction, onEvent) {
    const response = await fetch(AI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction, today: DF.todayStr() }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS)
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let result = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);

        let event = "message";
        let data = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (!data) continue;

        const payload = JSON.parse(data);
        if (event === "result") result = payload;
        else onEvent(event, payload);
      }
    }

    if (!result) throw new Error("The AI server ended without a result.");
    return result;
  }

  // Turns low-level failures into messages a person can act on.
  async function askAiStream(instruction, onEvent) {
    try {
      return await readAiStream(instruction, onEvent);
    } catch (error) {
      if (error.name === "TimeoutError") {
        throw new Error("The AI took too long to respond.");
      }
      if (error instanceof TypeError) {
        throw new Error("Can't reach the AI server. Is it running on 127.0.0.1:3000?");
      }
      throw error;
    }
  }

  $("aiAddBtn").addEventListener("click", async () => {
    const instruction = $("newTitle").value.trim();

    if (!instruction) {
      showAiMessage("Type a task first, then click AI Add.", true);
      $("newTitle").focus();
      return;
    }

    const button = $("aiAddBtn");
    const streamBox = $("aiStream");

    $("aiMsg").hidden = true;
    button.disabled = true;
    button.textContent = "Thinking...";
    streamBox.hidden = false;
    streamBox.textContent = "";

    try {
      const result = await askAiStream(instruction, (event, data) => {
        if (event === "chunk") streamBox.textContent += data.text;
        if (event === "busy") streamBox.textContent = "Gemini is busy, trying again shortly...";
        if (event === "validation") {
          streamBox.textContent = `Attempt ${data.attempt} failed validation: ${data.errors.join("; ")}\n${data.willRetry ? "Retrying once..." : ""}\n`;
        }
      });

      if (!result.success) {
        throw new Error(result.error || "AI validation failed.");
      }

      await addTask(result.task);

      $("newTitle").value = "";
      renderPreview();
      showAiMessage("AI task created.");
    } catch (error) {
      // Fall back to the offline parser: same path as the normal Add button.
      showAiMessage(`AI failed: ${error.message}\nAdded with the offline parser instead.`, true);
      $("addForm").requestSubmit();
    } finally {
      streamBox.hidden = true;
      button.disabled = false;
      button.textContent = "✨ AI Add";
    }
  });
  $("newTitle").addEventListener("input", renderPreview);
  $("newPrio").onclick = () => { newPrio = (newPrio + 1) % 3; setPrioButton(); };
  $("optsBtn").onclick = () => setExpanded($("optsBtn"), $("opts"), $("opts").hidden);

  document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => {
    view = b.dataset.view;
    chrome.storage.local.set({ lastView: view });
    if (query) setSearch(false); else render();
  }));

  // search
  $("searchBtn").onclick = () => setSearch($("searchBar").hidden);
  $("searchInput").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); render(); });
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); setSearch(true); }
    if (e.key === "Escape" && !$("searchBar").hidden) { e.preventDefault(); setSearch(false); $("newTitle").focus(); }
  });

  // per-task pickers
  $("datePicker").onchange = (e) => {
    const t = find(pickerTaskId);
    if (t && e.target.value) mutate(() => { t.due = e.target.value; t.notified = false; });
  };
  $("timePicker").onchange = (e) => {
    const t = find(pickerTaskId);
    if (!t || !e.target.value) return;
    mutate(() => {
      t.remind = e.target.value;
      if (!t.due) t.due = DF.todayStr();
      t.notified = false;
    });
  };

  // footer + settings
  $("clearDone").onclick = () => mutate(() => { tasks = tasks.filter((t) => !t.done); });
  $("settingsBtn").onclick = () => setExpanded($("settingsBtn"), $("settings"), $("settings").hidden);
  $("digestOn").checked = !!settings.digest;
  $("digestTime").value = settings.digestTime || "08:30";
  const syncWaterCfg = () => $("waterCfg").classList.toggle("off", !$("waterOn").checked);
  $("waterOn").checked = !!settings.water.on;
  $("waterGoal").value = settings.water.goal;
  $("waterFrom").value = settings.water.from;
  $("waterTo").value = settings.water.to;
  syncWaterCfg();
  const saveSettings = async () => {
    const from = $("waterFrom").value || "09:00";
    let to = $("waterTo").value || "18:00";
    if (to <= from) { to = settings.water.to > from ? settings.water.to : "23:59"; $("waterTo").value = to; }
    const goal = Math.min(12, Math.max(1, Math.round(Number($("waterGoal").value)) || 8));
    $("waterGoal").value = goal;
    const stored = (await chrome.storage.local.get("settings")).settings || {};
    settings = {
      ...stored, // keeps the background worker's bookkeeping (e.g. last summary date)
      digest: $("digestOn").checked,
      digestTime: $("digestTime").value || "08:30",
      water: { on: $("waterOn").checked, goal, from, to },
    };
    if (stored.digestTime !== settings.digestTime) delete settings.lastDigest;
    await chrome.storage.local.set({ settings });
    syncWaterCfg();
    renderWater();
  };
  const endPromo = () => { waterPromoSeen = true; chrome.storage.local.set({ waterPromoSeen: true }); };
  $("waterPromoOn").onclick = () => { endPromo(); $("waterOn").checked = true; saveSettings(); };
  $("waterPromoX").onclick = () => { endPromo(); renderWater(); };
  for (const id of ["digestOn", "digestTime", "waterOn", "waterGoal", "waterFrom", "waterTo"]) $(id).onchange = saveSettings;
  $("exportBtn").onclick = exportTasks;
  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = (e) => { const f = e.target.files[0]; if (f) importTasks(f); e.target.value = ""; };
  $("helpBtn").onclick = () => showWelcome(false);

  $("toastUndo").onclick = () => {
    if (!lastDeleted) return;
    const { task, idx } = lastDeleted;
    lastDeleted = null;
    $("toast").hidden = true;
    mutate(() => tasks.splice(Math.min(idx, tasks.length), 0, task));
  };

  // stay in sync with the background worker (e.g. "Mark done" on a notification)
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || document.querySelector(".edit")) return;
    if (c.tasks) tasks = c.tasks.newValue || [];
    if (c.stats) stats = c.stats.newValue || {};
    if (c.tasks || c.stats) render();
    if (c.water) { water = c.water.newValue; renderWater(); }
  });

  setPrioButton();
  render();
  renderWater();
  renderPreview();
  if (!data.onboarded) showWelcome(true);
  else $("newTitle").focus();
});
