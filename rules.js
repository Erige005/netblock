// Chuyển một mục người dùng nhập thành rule declarativeNetRequest.
// Rule chạy trong network stack của Chrome: request bị huỷ trước khi gửi đi.

export const RESOURCE_TYPES = [
  "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object",
  "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport",
  "webbundle", "other",
];

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function parseEntry(raw) {
  let s = raw.trim().toLowerCase();
  if (!s) return null;

  // Có * (trừ dạng *.domain.com) -> urlFilter thô
  if (s.includes("*") && !/^\*\.[^*/]+$/.test(s)) return { type: "pattern", value: s };

  // URL đầy đủ -> lấy host
  if (s.includes("://")) {
    try { s = new URL(s).hostname; } catch { return null; }
  }
  s = s.replace(/^\[|\]$/g, "");

  const cidr = s.match(/^([\d.]+)\/(\d{1,2})$/);
  if (cidr && IPV4.test(cidr[1]) && +cidr[2] <= 32) {
    return { type: "cidr", value: `${cidr[1]}/${+cidr[2]}` };
  }
  if (IPV4.test(s)) return { type: "ip", value: s };
  if (s.includes(":") && /^[0-9a-f:.]+$/.test(s)) return { type: "ip6", value: s };
  if (s.includes("/")) return { type: "pattern", value: s };

  s = s.replace(/^\*\./, "").replace(/^www\./, "").replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null;
  return { type: "domain", value: s };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Regex khớp host trong URL, bỏ qua scheme/userinfo/port
const hostRegex = (host) =>
  `^[a-z][a-z0-9+.-]*://(?:[^/@]*@)?${host}(?::\\d+)?(?:[/?#]|$)`;

const wrap = (s) => (s.includes("|") ? `(?:${s})` : s);

// Regex cho các số cùng số chữ số trong [lo, hi]
function digitRange(lo, hi) {
  if (lo.length === 1) return lo === hi ? lo : `[${lo}-${hi}]`;
  if (lo[0] === hi[0]) return lo[0] + wrap(digitRange(lo.slice(1), hi.slice(1)));
  const n = lo.length - 1;
  const zeros = "0".repeat(n), nines = "9".repeat(n);
  const parts = [];
  let a = +lo[0], b = +hi[0], tail = null;
  if (lo.slice(1) !== zeros) {
    parts.push(lo[0] + wrap(digitRange(lo.slice(1), nines)));
    a++;
  }
  if (hi.slice(1) !== nines) {
    tail = hi[0] + wrap(digitRange(zeros, hi.slice(1)));
    b--;
  }
  if (a <= b) parts.push((a === b ? a : `[${a}-${b}]`) + `\\d{${n}}`);
  if (tail) parts.push(tail);
  return parts.join("|");
}

function numRange(lo, hi) {
  const parts = [];
  for (const [a, b] of [[0, 9], [10, 99], [100, 255]]) {
    const l = Math.max(lo, a), h = Math.min(hi, b);
    if (l <= h) parts.push(digitRange(String(l), String(h)));
  }
  return wrap(parts.join("|"));
}

function cidrRegex(cidr) {
  const [ip, bits] = cidr.split("/");
  const octets = ip.split(".").map(Number);
  return octets.map((o, i) => {
    const b = Math.min(Math.max(+bits - 8 * i, 0), 8);
    if (b === 8) return String(o);
    if (b === 0) return "\\d{1,3}";
    const mask = (0xff << (8 - b)) & 0xff;
    const lo = o & mask;
    return numRange(lo, lo | (~mask & 0xff));
  }).join("\\.");
}

export function conditionFor({ type, value }) {
  const base = { resourceTypes: RESOURCE_TYPES };
  switch (type) {
    case "domain":
      // requestDomains khớp cả subdomain
      return { ...base, requestDomains: [value] };
    case "ip":
      return { ...base, regexFilter: hostRegex(esc(value)) };
    case "ip6":
      return { ...base, regexFilter: hostRegex(`\\[${esc(value)}\\]`) };
    case "cidr":
      return { ...base, regexFilter: hostRegex(cidrRegex(value)) };
    case "pattern":
      return { ...base, urlFilter: value };
  }
}

export const blockRule = (id, entry) => ({
  id,
  priority: 1,
  action: { type: "block" },
  condition: conditionFor(entry),
});

// Phân giải domain ra IP qua DNS-over-HTTPS để chặn cả khi truy cập thẳng bằng IP
export async function resolveIPs(domain) {
  const ask = async (t) => {
    const r = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${t}`,
      { headers: { accept: "application/dns-json" } },
    );
    const j = await r.json();
    return (j.Answer || [])
      .filter((a) => a.type === (t === "A" ? 1 : 28))
      .map((a) => a.data.toLowerCase());
  };
  const res = await Promise.allSettled([ask("A"), ask("AAAA")]);
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}
