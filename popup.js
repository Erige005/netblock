import { parseEntry, resolveIPs } from "./rules.js";
import { isActive, sync } from "./schedule.js";

const $ = (id) => document.getElementById(id);

let entries = [];
let nextId = 1;

async function load() {
  const s = await chrome.storage.local.get({ entries: [], nextId: 1 });
  entries = s.entries;
  nextId = s.nextId;
  render();
}

const save = () => chrome.storage.local.set({ entries, nextId });

const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

function readSchedule() {
  if (!$("useSchedule").checked) return null;
  const days = [...$("days").querySelectorAll("input:checked")].map((i) => +i.value);
  const from = $("from").value, to = $("to").value;
  if (!days.length || !from || !to) return undefined;
  return { days, from, to };
}

function scheduleText(s) {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => s.days.includes(d)).map((d) => DAY_NAMES[d]);
  return `${s.from}–${s.to} · ${days.length === 7 ? "mỗi ngày" : days.join(" ")}`;
}

function msg(text) {
  $("msg").textContent = text || "";
}

async function addMany(lines) {
  msg();
  const resolve = $("resolve").checked;
  const schedule = readSchedule();
  if (schedule === undefined) { msg("Chọn ít nhất một ngày và giờ"); return []; }
  let count = 0;
  const added = [];
  const bad = [];

  for (const line of lines) {
    const e = parseEntry(line);
    if (!e) { if (line.trim()) bad.push(line.trim()); continue; }
    if (entries.some((x) => x.value === e.value) || added.some((x) => x.value === e.value)) continue;

    const ruleIds = [nextId++];

    let ips = [];
    if (resolve && e.type === "domain") {
      ips = await resolveIPs(e.value).catch(() => []);
      for (const _ of ips) ruleIds.push(nextId++);
    }
    count += ruleIds.length;
    added.push({ ...e, ruleIds, ips, ...(schedule && { schedule }) });
  }

  if (count) {
    const prev = entries;
    entries = [...added, ...entries];
    await save();
    try {
      await sync();
    } catch (err) {
      entries = prev;
      await save();
      await sync().catch(() => {});
      msg("Lỗi: " + err.message);
      return [];
    }
    render();
  }
  if (bad.length) msg("Không hiểu: " + bad.join(", "));
  return added;
}

async function remove(value) {
  const e = entries.find((x) => x.value === value);
  if (!e) return;
  entries = entries.filter((x) => x !== e);
  await save();
  await sync();
  render();
}

function render() {
  const q = $("filter").value.trim().toLowerCase();
  const list = $("list");
  list.replaceChildren();
  for (const e of entries) {
    if (q && !e.value.includes(q)) continue;
    const li = document.createElement("li");
    const on = isActive(e);
    if (!on) li.classList.add("off");
    const v = document.createElement("span");
    v.className = "v";
    v.textContent = e.value;
    v.title = e.value;
    if (e.ips?.length) {
      const ips = document.createElement("span");
      ips.className = "ips";
      ips.textContent = e.ips.join(", ");
      v.append(ips);
    }
    if (e.schedule) {
      const sch = document.createElement("span");
      sch.className = "sch";
      sch.textContent = `${on ? "Đang chặn" : "Tạm mở"} · ${scheduleText(e.schedule)}`;
      v.append(sch);
    }
    const t = document.createElement("span");
    t.className = "t";
    t.textContent = e.type;
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "×";
    x.title = "Bỏ chặn";
    x.onclick = () => remove(e.value);
    li.append(v, t, x);
    list.append(li);
  }
  $("count").textContent = `${entries.length} mục`;
}

$("add").onsubmit = async (ev) => {
  ev.preventDefault();
  const added = await addMany($("input").value.split(/[\n,\s]+/));
  if (added.length) $("input").value = "";
};

$("input").onkeydown = (ev) => {
  if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) $("add").requestSubmit();
};

$("blockCurrent").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^(https?|wss?):/.test(tab.url)) return msg("Trang này không chặn được");
  const added = await addMany([tab.url]);
  if (added.length) chrome.tabs.reload(tab.id);
};

$("filter").oninput = render;
$("useSchedule").onchange = () => { $("schedule").hidden = !$("useSchedule").checked; };

load().then(sync);
