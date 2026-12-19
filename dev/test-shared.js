// node dev/test-shared.js
const assert = require("assert");
const DF = require("../daily-focus/shared.js");

const now = new Date(2026, 11, 12, 10, 0); // Sat 12 Dec 2026, 10:00
const P = (t) => DF.parseQuick(t, now);
let n = 0;
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n++; };

// smart typing
eq(P("Call bank tomorrow 3pm !high"), { priority: 2, due: "2026-12-13", remind: "15:00", title: "Call bank" });
eq(P("Buy milk"), { title: "Buy milk" });
eq(P("Buy sun cream"), { title: "Buy sun cream" });
eq(P("Send weekly report"), { title: "Send weekly report" });
eq(P("Review today's numbers"), { title: "Review today's numbers" });
eq(P("Visit the market 5 times"), { title: "Visit the market 5 times" });
eq(P("Standup every weekday 9:30am"), { repeat: "weekdays", remind: "09:30", due: "2026-12-14", title: "Standup" });
eq(P("Gym every monday"), { repeat: "weekly", due: "2026-12-14", title: "Gym" });
eq(P("Water plants every day"), { repeat: "daily", title: "Water plants" });
eq(P("Pay rent every month on jan 1"), { repeat: "monthly", due: "2027-01-01", title: "Pay rent" });
eq(P("Dentist on friday at 14:30"), { due: "2026-12-18", remind: "14:30", title: "Dentist" });
eq(P("Report next week !med"), { priority: 1, due: "2026-12-19", title: "Report" });
eq(P("Trip in 3 days"), { due: "2026-12-15", title: "Trip" });
eq(P("Party 25 dec"), { due: "2026-12-25", title: "Party" });
eq(P("Taxes March 3rd"), { due: "2027-03-03", title: "Taxes" });
eq(P("Lunch 11am"), { remind: "11:00", due: "2026-12-12", title: "Lunch" });
eq(P("Wake up 7am"), { remind: "07:00", due: "2026-12-13", title: "Wake up" });
eq(P("Wow!"), { title: "Wow!" });
eq(P("tomorrow"), { due: "2026-12-13", title: "tomorrow" });
eq(P("Meet on sat"), { due: "2026-12-19", title: "Meet" });
eq(P("Learn guitar someday"), { due: null, title: "Learn guitar" });
eq(P("Feb 30 party"), { title: "Feb 30 party" });

// repeats
eq(DF.nextDue("2026-12-12", "daily", "2026-12-12"), "2026-12-13");
eq(DF.nextDue("2026-12-11", "weekdays", "2026-12-12"), "2026-12-14"); // Fri -> Mon
eq(DF.nextDue("2026-12-01", "weekly", "2026-12-12"), "2026-12-15"); // overdue jumps to the future
eq(DF.nextDue("2027-01-31", "monthly", "2026-12-12"), "2027-02-28");
eq(DF.nextDue("2026-12-18", "weekly", "2026-12-12"), "2026-12-25"); // done early

// completing + stats
const mk = (o) => ({ id: "a", title: "t", done: false, priority: 0, due: "2026-12-12", remind: "09:00", repeat: null, notified: true, created: 1, completedAt: null, ...o });
let st = { tasks: [mk({ repeat: "daily" })], stats: {} };
DF.setDone(st, "a", true, now.getTime());
eq(st.tasks.length, 2);
eq(st.tasks[1].due, "2026-12-13");
eq(st.tasks[1].notified, false);
eq(st.tasks[1].done, false);
eq(st.stats, { "2026-12-12": 1 });
DF.setDone(st, "a", false, now.getTime()); // undo removes the spawned copy
eq(st.tasks.length, 1);
eq(st.stats, {});
eq(st.tasks[0].done, false);

st = { tasks: [mk({})], stats: { "2026-12-11": 2, "2026-12-10": 1, "2026-12-08": 4, "2026-12-06": 9 } };
DF.setDone(st, "a", true, now.getTime());
eq(st.tasks.length, 1);
eq(DF.streak(st.stats, "2026-12-12"), 3);
eq(DF.weekCount(st.stats, "2026-12-12"), 8); // Mon 7 Dec .. Sat 12 Dec
eq(DF.streak({ "2026-12-11": 1 }, "2026-12-12"), 1); // today not done yet, streak still alive
eq(DF.streak({}, "2026-12-12"), 0);

// water
const cfg = { on: true, goal: 8, from: "09:00", to: "18:00" };
eq(DF.waterSlots(cfg).map(DF.minsToHhmm), ["09:00", "10:08", "11:15", "12:23", "13:30", "14:38", "15:45", "16:53"]);
const at = (h, m) => new Date(2026, 11, 12, h, m);
eq(DF.waterCheck(cfg, null, at(8, 59)).notify, false); // before hours
let r = DF.waterCheck(cfg, null, at(9, 0));
eq([r.notify, r.water.lastSlot], [true, 0]);
eq(DF.waterCheck(cfg, r.water, at(9, 30)).notify, false); // same slot, no repeat
r = DF.waterCheck(cfg, { date: "2026-12-12", count: 3, lastSlot: 0 }, at(10, 10));
eq([r.notify, r.water.lastSlot], [false, 1]); // ahead of schedule: no nag
r = DF.waterCheck(cfg, { date: "2026-12-12", count: 1, lastSlot: 1 }, at(11, 15));
eq(r.notify, true); // behind schedule
eq(DF.waterCheck(cfg, { date: "2026-12-12", count: 8, lastSlot: 6 }, at(16, 53)).notify, false); // goal reached
eq(DF.waterCheck(cfg, null, at(18, 30)).notify, false); // after hours
eq(DF.waterCheck({ ...cfg, on: false }, null, at(12, 0)).notify, false);
eq(DF.waterCheck(cfg, { date: "2026-12-11", count: 8, lastSlot: 7 }, at(9, 0)).water.count, 0); // new day resets
eq(DF.waterNext(cfg, at(12, 0)), "12:23");
eq(DF.waterNext(cfg, at(17, 0)), null);

console.log(`${n} checks passed`);
