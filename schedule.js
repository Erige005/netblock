import { blockRule } from "./rules.js";

// Khung giờ: { days: [0..6] (0 = CN), from: "HH:MM", to: "HH:MM" }; from > to = qua đêm.
// entry.schedules rỗng/không có = luôn chặn.
const mins = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

// Bản cũ lưu một khung ở entry.schedule
export const schedulesOf = (e) => e.schedules || (e.schedule ? [e.schedule] : []);

export function isActive(entry, now = new Date()) {
  const list = schedulesOf(entry);
  return !list.length || list.some((s) => inRange(s, now));
}

function inRange(s, now) {
  const t = now.getHours() * 60 + now.getMinutes();
  const day = now.getDay();
  const from = mins(s.from), to = mins(s.to);
  if (from === to) return s.days.includes(day);
  if (from < to) return s.days.includes(day) && t >= from && t < to;
  return (s.days.includes(day) && t >= from) || (s.days.includes((day + 6) % 7) && t < to);
}

// Mốc from/to gần nhất trong tương lai, để hẹn alarm đúng lúc đổi trạng thái
function nextBoundary(entries, now = new Date()) {
  let next = Infinity;
  for (const e of entries) {
    for (const s of schedulesOf(e)) for (let d = 0; d <= 7; d++) {
      for (const hhmm of [s.from, s.to]) {
        const m = mins(hhmm);
        const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d,
          Math.floor(m / 60), m % 60).getTime();
        if (t > now.getTime() && t < next) next = t;
      }
    }
  }
  return next;
}

const rulesOf = (e) => [
  blockRule(e.ruleIds[0], e),
  ...(e.ips || []).map((ip, i) =>
    blockRule(e.ruleIds[i + 1], { type: ip.includes(":") ? "ip6" : "ip", value: ip })),
];

// Đồng bộ rule đang bật với danh sách + giờ hiện tại
export async function sync() {
  const { entries = [] } = await chrome.storage.local.get("entries");
  const desired = entries.filter((e) => isActive(e)).flatMap(rulesOf);
  const desiredIds = new Set(desired.map((r) => r.id));
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const existingIds = new Set(existing.map((r) => r.id));

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [...existingIds].filter((id) => !desiredIds.has(id)),
    addRules: desired.filter((r) => !existingIds.has(r.id)),
  });

  await chrome.alarms.clear("tick");
  const when = nextBoundary(entries);
  if (when !== Infinity) chrome.alarms.create("tick", { when: when + 1000 });
}
