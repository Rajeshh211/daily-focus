// Shared logic for the popup and the background worker (also loadable in Node for tests).
(function (root) {
  "use strict";
  const DF = {};

  /* ---------- dates ---------- */
  DF.fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  DF.parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  DF.todayStr = (now) => DF.fmt(now || new Date());
  DF.addDays = (n, from) => {
    const d = from ? DF.parse(from) : new Date();
    d.setDate(d.getDate() + n);
    return DF.fmt(d);
  };
  DF.hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  DF.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- repeating tasks ---------- */
  DF.REPEATS = { daily: "Every day", weekdays: "Weekdays", weekly: "Every week", monthly: "Every month" };

  function step(due, repeat) {
    const d = DF.parse(due);
    if (repeat === "daily") d.setDate(d.getDate() + 1);
    else if (repeat === "weekly") d.setDate(d.getDate() + 7);
    else if (repeat === "weekdays") {
      do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
    } else if (repeat === "monthly") {
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
    }
    return DF.fmt(d);
  }
  // Next due date after `due`, always in the future relative to `today`.
  DF.nextDue = (due, repeat, today) => {
    let next = step(due, repeat);
    while (next <= today) next = step(next, repeat);
    return next;
  };

  // "Weekdays" tasks never start on a weekend.
  DF.alignDue = (due, repeat) => {
    if (repeat !== "weekdays" || !due) return due;
    const d = DF.parse(due);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return DF.fmt(d);
  };

  /* ---------- completing tasks (handles repeats + stats) ---------- */
  // state = { tasks, stats }; mutated in place.
  DF.setDone = (state, id, done, nowMs) => {
    const now = nowMs || Date.now();
    const t = state.tasks.find((x) => x.id === id);
    if (!t || t.done === done) return;
    state.stats = state.stats || {};
    if (done) {
      t.done = true;
      t.completedAt = now;
      const day = DF.fmt(new Date(now));
      state.stats[day] = (state.stats[day] || 0) + 1;
      if (t.repeat && t.due) {
        const next = { ...t, id: DF.uid(), done: false, completedAt: null, notified: false, spawnedId: null, created: now };
        next.due = DF.nextDue(t.due, t.repeat, day);
        t.spawnedId = next.id;
        state.tasks.push(next);
      }
    } else {
      if (t.completedAt) {
        const day = DF.fmt(new Date(t.completedAt));
        if (state.stats[day] > 1) state.stats[day]--; else delete state.stats[day];
      }
      if (t.spawnedId) {
        const i = state.tasks.findIndex((x) => x.id === t.spawnedId && !x.done);
        if (i >= 0) state.tasks.splice(i, 1);
        t.spawnedId = null;
      }
      t.done = false;
      t.completedAt = null;
    }
    // keep stats small
    const cutoff = DF.addDays(-90, DF.fmt(new Date(now)));
    for (const k of Object.keys(state.stats)) if (k < cutoff) delete state.stats[k];
  };

  /* ---------- progress stats ---------- */
  DF.weekCount = (stats, today) => {
    const d = DF.parse(today);
    const back = (d.getDay() + 6) % 7; // days since Monday
    let n = 0;
    for (let i = 0; i <= back; i++) n += (stats || {})[DF.addDays(-i, today)] || 0;
    return n;
  };
  DF.streak = (stats, today) => {
    stats = stats || {};
    let day = stats[today] ? today : DF.addDays(-1, today);
    let n = 0;
    while (stats[day]) { n++; day = DF.addDays(-1, day); }
    return n;
  };

  /* ---------- water reminders ---------- */
  DF.WATER_DEFAULT = { on: false, goal: 8, from: "09:00", to: "18:00" };
  const mins = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  DF.minsToHhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  // Reminder times (minutes after midnight), spread evenly over the chosen hours.
  DF.waterSlots = (cfg) => {
    const from = mins(cfg.from), to = mins(cfg.to), n = cfg.goal;
    const out = [];
    for (let i = 0; i < n; i++) out.push(Math.round(from + (i * (to - from)) / n));
    return out;
  };
  // Today's water record; starts fresh each day.
  DF.waterToday = (w, today) => (w && w.date === today ? w : { date: today, count: 0, lastSlot: -1 });
  // Decides whether to nudge now. Returns { water, notify } (water is updated when a new slot is reached).
  DF.waterCheck = (cfg, w, now) => {
    const today = DF.fmt(now);
    const water = { ...DF.waterToday(w, today) };
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (!cfg || !cfg.on || nowMin < mins(cfg.from) || nowMin > mins(cfg.to)) return { water, notify: false };
    const slots = DF.waterSlots(cfg);
    let idx = -1;
    for (let i = 0; i < slots.length; i++) if (slots[i] <= nowMin) idx = i;
    if (idx <= water.lastSlot) return { water, notify: false };
    water.lastSlot = idx;
    // only nudge when behind schedule
    return { water, notify: water.count < Math.min(idx + 1, cfg.goal), changed: true };
  };
  // Next reminder time today as "HH:MM", or null.
  DF.waterNext = (cfg, now) => {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const next = DF.waterSlots(cfg).find((s) => s > nowMin);
    return next === undefined ? null : DF.minsToHhmm(next);
  };

  /* ---------- smart typing ---------- */
  const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const WD_ABBR = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
  const ABBR = "thurs|thur|tues|sun|mon|tue|wed|thu|fri|sat";
  const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const PRE = "(?:(?:on|by|due)\\s+)?";
  const wdIndex = (w) => { w = w.toLowerCase(); return WD.includes(w) ? WD.indexOf(w) : WD_ABBR[w]; };

  function nextWeekday(now, wd, allowToday) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let diff = (wd - d.getDay() + 7) % 7;
    if (diff === 0 && !allowToday) diff = 7;
    d.setDate(d.getDate() + diff);
    return DF.fmt(d);
  }
  function monthDay(now, monName, dayNum) {
    const m = MONTHS.indexOf(monName.toLowerCase().slice(0, 3));
    const day = Number(dayNum);
    let y = now.getFullYear();
    const today = new Date(y, now.getMonth(), now.getDate());
    if (new Date(y, m, day) < today) y++;
    const last = new Date(y, m + 1, 0).getDate();
    if (day < 1 || day > last) return null;
    return DF.fmt(new Date(y, m, day));
  }

  // "Call bank tomorrow 3pm !high" -> { title: "Call bank", due, remind, priority }
  // Fields that were not found in the text are left undefined.
  DF.parseQuick = (text, nowArg) => {
    const now = nowArg || new Date();
    const out = {};
    let s = " " + text + " ";
    const take = (re, fn) => {
      const m = re.exec(s);
      if (!m || fn(m) === false) return false;
      s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
      return true;
    };
    const today = DF.fmt(now);

    // priority: !high !med !low (or !h !m !l, !!)
    take(/(?<=\s)(!!|!(?:high|h|medium|med|m|low|l))(?=\s)/i, (m) => {
      const k = m[1].toLowerCase();
      out.priority = k === "!!" || k.startsWith("!h") ? 2 : k.startsWith("!m") ? 1 : 0;
    });

    // repeat: every day / weekday / week / month / <weekday>
    take(/\bevery\s*day\b/i, () => { out.repeat = "daily"; }) ||
      take(/\bevery\s+weekday\b/i, () => { out.repeat = "weekdays"; }) ||
      take(/\bevery\s+week\b/i, () => { out.repeat = "weekly"; }) ||
      take(/\bevery\s+month\b/i, () => { out.repeat = "monthly"; }) ||
      take(new RegExp(`\\bevery\\s+(${WD.join("|")}|${ABBR})\\b`, "i"), (m) => {
        out.repeat = "weekly";
        out.due = nextWeekday(now, wdIndex(m[1]), true);
      });

    // date
    if (out.due === undefined) {
      take(/\b(?:someday|no\s+date)\b/i, () => { out.due = null; }) ||
        take(new RegExp(`\\b${PRE}today\\b(?!['’])`, "i"), () => { out.due = today; }) ||
        take(new RegExp(`\\b${PRE}(?:tomorrow|tmrw|tmr)\\b(?!['’])`, "i"), () => { out.due = DF.addDays(1, today); }) ||
        take(/\bnext\s+week\b/i, () => { out.due = DF.addDays(7, today); }) ||
        take(/\bin\s+(\d{1,2})\s+days?\b/i, (m) => { out.due = DF.addDays(Number(m[1]), today); }) ||
        take(new RegExp(`\\b${PRE}(?:next\\s+)?(${WD.join("|")})\\b(?!['’])`, "i"), (m) => { out.due = nextWeekday(now, wdIndex(m[1]), false); }) ||
        take(new RegExp(`\\b(?:on|by|due|next)\\s+(${ABBR})\\b`, "i"), (m) => { out.due = nextWeekday(now, wdIndex(m[1]), false); }) ||
        take(new RegExp(`\\b${PRE}(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i"), (m) => {
          const d = monthDay(now, m[1], m[2]);
          if (!d) return false;
          out.due = d;
        }) ||
        take(new RegExp(`\\b${PRE}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\b`, "i"), (m) => {
          const d = monthDay(now, m[2], m[1]);
          if (!d) return false;
          out.due = d;
        });
    }

    // time: 3pm, 3:30 pm, 15:00 (optionally "at ...")
    take(/\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i, (m) => {
      let h = Number(m[1]);
      if (h < 1 || h > 12) return false;
      const pm = m[3].toLowerCase() === "pm";
      h = (h % 12) + (pm ? 12 : 0);
      out.remind = `${String(h).padStart(2, "0")}:${m[2] || "00"}`;
    }) ||
      take(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/, (m) => {
        out.remind = `${String(Number(m[1])).padStart(2, "0")}:${m[2]}`;
      });

    // a time without a date means the next time that clock time comes around
    if (out.remind && out.due === undefined) {
      out.due = out.remind > DF.hhmm(now) ? today : DF.addDays(1, today);
    }

    if (out.due !== undefined) out.due = DF.alignDue(out.due, out.repeat);

    const title = s.replace(/\s+/g, " ").trim().replace(/[\s,;:-]+$/, "");
    out.title = title || text.trim();
    return out;
  };

  root.DF = DF;
  if (typeof module !== "undefined" && module.exports) module.exports = DF;
})(typeof self !== "undefined" ? self : globalThis);
