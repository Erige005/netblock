import { parseEntry, resolveIPs } from "./rules.js";
import { isActive, schedulesOf, sync } from "./schedule.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

let entries = [];
let nextId = 1;
let editing = null; // value của mục đang mở bảng sửa giờ

async function load() {
  const s = await chrome.storage.local.get({ entries: [], nextId: 1 });
  entries = s.entries;
  nextId = s.nextId;
  render();
}

const save = () => chrome.storage.local.set({ entries, nextId });

const DAY_NAMES = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DEFAULT_RANGE = { days: [1, 2, 3, 4, 5], from: "08:00", to: "17:00" };

function scheduleText(s) {
  const days = WEEK.filter((d) => s.days.includes(d)).map((d) => DAY_NAMES[d]);
  return `${s.from}–${s.to} · ${days.length === 7 ? "mỗi ngày" : days.join(" ")}`;
}

// Một khung giờ: ô từ/đến + chọn ngày. read() trả null nếu chưa hợp lệ.
function rangeEditor(range, onRemove) {
  const from = el("input", { type: "time", value: range.from });
  const to = el("input", { type: "time", value: range.to });
  const days = WEEK.map((d) =>
    el("label", {}, el("input", { type: "checkbox", value: d, checked: range.days.includes(d) }), DAY_NAMES[d]));
  const head = el("div", { className: "row" }, el("span", {}, "Từ ", from, " đến ", to),
    el("button", { type: "button", className: "x", textContent: "×", title: "Xoá khung này", onclick: onRemove }));
  const node = el("div", { className: "range" }, head, el("div", { className: "days" }, ...days));
  node.read = () => {
    const picked = days.map((l) => l.firstChild).filter((i) => i.checked).map((i) => +i.value);
    return picked.length && from.value && to.value ? { days: picked, from: from.value, to: to.value } : null;
  };
  return node;
}

// Danh sách nhiều khung giờ có nút thêm/xoá. read() trả undefined nếu có khung chưa hợp lệ.
function rangeList(ranges) {
  const box = el("div", { className: "ranges" });
  const addBtn = el("button", { type: "button", className: "ghost small", textContent: "+ Thêm khung giờ",
    onclick: () => add(DEFAULT_RANGE) });
  const add = (r) => {
    const ed = rangeEditor(r, () => ed.remove());
    box.insertBefore(ed, addBtn);
  };
  box.append(addBtn);
  ranges.forEach(add);
  box.read = () => {
    const list = [...box.querySelectorAll(".range")].map((r) => r.read());
    return list.includes(null) ? undefined : list;
  };
  return box;
}

const formRanges = rangeList([DEFAULT_RANGE]);
$("schedule").append(formRanges);

function msg(text) {
  $("msg").textContent = text || "";
}

// Lưu entries rồi áp rule; lỗi thì quay về prev
async function commit(prev) {
  await save();
  try {
    await sync();
    return true;
  } catch (err) {
    entries = prev;
    await save();
    await sync().catch(() => {});
    msg("Lỗi: " + err.message);
    return false;
  } finally {
    render();
  }
}

async function addMany(lines) {
  msg();
  const resolve = $("resolve").checked;
  const schedules = $("useSchedule").checked ? formRanges.read() : [];
  if (!schedules) { msg("Mỗi khung giờ cần ít nhất một ngày và đủ giờ"); return []; }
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
    added.push({ ...e, ruleIds, ips, schedules });
  }

  if (added.length) {
    const prev = entries;
    entries = [...added, ...entries];
    if (!(await commit(prev))) return [];
  }
  if (bad.length) msg("Không hiểu: " + bad.join(", "));
  return added;
}

async function remove(value) {
  const prev = entries;
  entries = entries.filter((x) => x.value !== value);
  await commit(prev);
}

async function setSchedules(value, schedules) {
  const prev = entries;
  entries = entries.map((x) => {
    if (x.value !== value) return x;
    const { schedule, ...rest } = x;
    return { ...rest, schedules };
  });
  editing = null;
  await commit(prev);
}

function editorFor(e) {
  const list = rangeList(schedulesOf(e));
  const ok = el("button", { type: "button", textContent: "Lưu", onclick: () => {
    const s = list.read();
    if (!s) return msg("Mỗi khung giờ cần ít nhất một ngày và đủ giờ");
    msg();
    setSchedules(e.value, s);
  } });
  const cancel = el("button", { type: "button", className: "ghost", textContent: "Huỷ",
    onclick: () => { editing = null; render(); } });
  return el("div", { className: "editor" },
    el("p", { className: "hint", textContent: "Không có khung nào = luôn chặn" }),
    list, el("div", { className: "row end" }, cancel, ok));
}

function render() {
  const q = $("filter").value.trim().toLowerCase();
  const list = $("list");
  list.replaceChildren();
  for (const e of entries) {
    if (q && !e.value.includes(q)) continue;
    const on = isActive(e);
    const ranges = schedulesOf(e);

    const v = el("span", { className: "v", title: "Bấm để sửa giờ chặn" }, e.value);
    v.onclick = () => { editing = editing === e.value ? null : e.value; render(); };
    if (e.ips?.length) v.append(el("span", { className: "ips", textContent: e.ips.join(", ") }));
    v.append(el("span", { className: "sch", textContent: ranges.length
      ? `${on ? "Đang chặn" : "Tạm mở"} · ${ranges.map(scheduleText).join("\n")}`
      : "Luôn chặn" }));

    const li = el("li", { className: on ? "" : "off" },
      el("div", { className: "line" }, v,
        el("span", { className: "t", textContent: e.type }),
        el("button", { className: "x", textContent: "×", title: "Bỏ chặn", onclick: () => remove(e.value) })));
    if (editing === e.value) li.append(editorFor(e));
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
