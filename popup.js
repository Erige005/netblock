import { parseEntry, blockRule, resolveIPs } from "./rules.js";

const dnr = chrome.declarativeNetRequest;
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

function msg(text) {
  $("msg").textContent = text || "";
}

async function addMany(lines) {
  msg();
  const resolve = $("resolve").checked;
  const addRules = [];
  const added = [];
  const bad = [];

  for (const line of lines) {
    const e = parseEntry(line);
    if (!e) { if (line.trim()) bad.push(line.trim()); continue; }
    if (entries.some((x) => x.value === e.value) || added.some((x) => x.value === e.value)) continue;

    const ruleIds = [nextId];
    addRules.push(blockRule(nextId++, e));

    let ips = [];
    if (resolve && e.type === "domain") {
      ips = await resolveIPs(e.value).catch(() => []);
      for (const ip of ips) {
        ruleIds.push(nextId);
        addRules.push(blockRule(nextId++, { type: ip.includes(":") ? "ip6" : "ip", value: ip }));
      }
    }
    added.push({ ...e, ruleIds, ips });
  }

  if (addRules.length) {
    try {
      await dnr.updateDynamicRules({ addRules });
    } catch (err) {
      msg("Lỗi: " + err.message);
      return [];
    }
    entries.unshift(...added);
    await save();
    render();
  }
  if (bad.length) msg("Không hiểu: " + bad.join(", "));
  return added;
}

async function remove(value) {
  const e = entries.find((x) => x.value === value);
  if (!e) return;
  await dnr.updateDynamicRules({ removeRuleIds: e.ruleIds });
  entries = entries.filter((x) => x !== e);
  await save();
  render();
}

function render() {
  const q = $("filter").value.trim().toLowerCase();
  const list = $("list");
  list.replaceChildren();
  for (const e of entries) {
    if (q && !e.value.includes(q)) continue;
    const li = document.createElement("li");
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

load();
