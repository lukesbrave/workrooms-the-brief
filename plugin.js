// The Brief: a finite, twice-daily digest of what changed across the business and what needs a decision.
// An edition is a published snapshot: a handful of stories, each with its evidence, and an end ("You're caught up").
// Editions are JSON in the Canvas of one private chat (EDITIONS), written by the owner's assistant. This plugin
// never changes them. What the reader has seen, reviewed or put aside lives in the Canvas of a second chat (STATE),
// which this plugin writes, so every device agrees; a copy is kept on the device.
// Reviewing a story never approves, closes or sends anything. The only thing that leaves the page is a prompt the
// reader chooses to send, into the chat where that work already lives.
// First version is wired to one owner's two chats; a client version would take these from settings.

export const inject = ["react", "pages", "relay", "navigation"];

const EDITIONS = "2da99bb8-276d-44dd-92b5-05e6a66dd186";
const STATE = "eb74e970-2263-44e9-9d17-cf5de01f341a";
const AGENT = "3b6b757e0baac9dfd36139e318c060869a121444d4852fce55faa17bcb1940ec";
const POLL_MS = 60000;
const KEY = "bravebrand.the-brief.state.1";
const MAX_STORIES = 10;

const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x, max) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const web = (x) => (typeof x === "string" && /^https:\/\/[^\s<>"]+$/.test(x) ? x : "");
const uuid = (x) => (typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x) ? x : "");
const hex = (x) => (typeof x === "string" && /^[0-9a-f]{64}$/.test(x) ? x : "");
const slug = (x) => (typeof x === "string" && /^[\w.:-]{1,80}$/.test(x) ? x : "");
const iso = (x) => (typeof x === "string" && !isNaN(new Date(x)) ? x : "");
const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
const STATUSES = ["ok", "partial", "stale", "unavailable"];

function parseEvidence(e) {
  if (!isObj(e)) return null;
  const id = slug(e.id);
  if (!id) return null;
  return { id, source: str(e.source, 60), occurredAt: iso(e.occurredAt), url: web(e.url), chat: uuid(e.chat), chatName: str(e.chatName, 80), excerpt: str(e.excerpt, 400) };
}
function parseAtom(a) {
  if (!isObj(a)) return null;
  const evidenceIds = Array.isArray(a.evidenceIds) ? a.evidenceIds.map(slug).filter(Boolean) : [];
  if (a.type === "metric") {
    const value = num(a.value);
    if (value === null || !str(a.label, 80)) return null;
    return { type: "metric", label: str(a.label, 80), value, unit: str(a.unit, 20), period: str(a.period, 60), baseline: num(a.baseline), baselinePeriod: str(a.baselinePeriod, 60), evidenceIds };
  }
  if (a.type === "quote" || a.type === "note") return str(a.text, 600) ? { type: a.type, text: str(a.text, 600), evidenceIds } : null;
  if (a.type === "artifact" || a.type === "link") return web(a.url) && str(a.label, 120) ? { type: a.type, label: str(a.label, 120), url: web(a.url), evidenceIds } : null;
  return null; // images wait until Workrooms can serve an asset by id
}
function parseAsk(a) {
  if (!isObj(a) || !str(a.prompt, 6000)) return null;
  const chat = uuid(a.chat);
  return { label: str(a.label, 40), prompt: str(a.prompt, 6000), chat, thread: chat ? hex(a.thread) : "", chatName: str(a.chatName, 80), agent: hex(a.agent), agentName: str(a.agentName, 60) };
}
function parseStory(s) {
  if (!isObj(s)) return null;
  const id = slug(s.id), headline = str(s.headline, 160), summary = str(s.summary, 700);
  if (!id || !headline || !summary) return null;
  const evidence = (Array.isArray(s.evidence) ? s.evidence : []).map(parseEvidence).filter(Boolean).slice(0, 8);
  const decision = isObj(s.decision) && str(s.decision.question, 300) ? { question: str(s.decision.question, 300), due: str(s.decision.due, 60) } : null;
  return {
    id, category: str(s.category, 30) || "Update", headline, summary, significance: str(s.significance, 500),
    priority: ["normal", "important", "urgent"].includes(s.priority) ? s.priority : "normal", occurredAt: iso(s.occurredAt),
    evidence, atoms: (Array.isArray(s.atoms) ? s.atoms : []).map(parseAtom).filter(Boolean).slice(0, 6),
    carryOver: s.carryOver === true, decision, ask: parseAsk(s.ask),
    agent: hex(s.agent), agentName: str(s.agentName, 60), room: str(s.room, 80), color: typeof s.color === "string" && /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color.toLowerCase() : "",
  };
}
function parseEdition(e) {
  if (!isObj(e)) return null;
  const id = slug(e.id), publishedAt = iso(e.publishedAt);
  if (!id || !publishedAt || (e.kind !== "morning" && e.kind !== "evening")) return null;
  const seen = new Set();
  const stories = (Array.isArray(e.stories) ? e.stories : []).map(parseStory).filter((s) => s && !seen.has(s.id) && seen.add(s.id)).slice(0, MAX_STORIES);
  const sourceCoverage = (Array.isArray(e.sourceCoverage) ? e.sourceCoverage : [])
    .filter((c) => isObj(c) && str(c.source, 60) && STATUSES.includes(c.status))
    .map((c) => ({ source: str(c.source, 60), status: c.status, note: str(c.note, 160) })).slice(0, 12);
  return { id, kind: e.kind, windowStart: iso(e.windowStart), windowEnd: iso(e.windowEnd), publishedAt, nextScheduledAt: iso(e.nextScheduledAt), sourceCoverage, stories };
}
/** The editions from the Canvas text, newest first. Anything that isn't a usable edition or story is left out. */
export function parseBrief(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { name: "", business: "", editions: [] }; }
  if (!isObj(raw) || !Array.isArray(raw.editions)) return { name: "", business: "", editions: [] };
  const seen = new Set();
  const editions = raw.editions.map(parseEdition).filter((e) => e && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt)).slice(0, 30);
  return { name: str(raw.name, 40), business: str(raw.business, 60), editions };
}

export const storyKey = (edition, story) => `${edition.id}/${story.id}`;
const FIELDS = ["seen", "reviewed", "later", "asked"];
export const emptyState = () => ({ v: 1, s: {} });
export function parseState(text) {
  try {
    const d = JSON.parse(text);
    if (!isObj(d) || d.v !== 1 || !isObj(d.s)) return emptyState();
    const s = {};
    for (const [k, v] of Object.entries(d.s)) {
      if (!isObj(v) || !/^[\w.:-]{1,80}\/[\w.:-]{1,80}$/.test(k)) continue;
      const e = {};
      for (const f of FIELDS) if (num(v[f]) !== null) e[f] = v[f];
      if (uuid(v.chat)) e.chat = v.chat;
      s[k] = e;
    }
    return { v: 1, s };
  } catch { return emptyState(); }
}
/** Two copies of the reader's marks become one: for each mark the later time wins. 0 means "cleared". */
export function mergeState(a, b) {
  const s = {};
  for (const k of new Set([...Object.keys(a.s), ...Object.keys(b.s)])) {
    const x = a.s[k] || {}, y = b.s[k] || {}, e = {};
    for (const f of FIELDS) {
      const t = Math.max(Math.abs(x[f] || 0), Math.abs(y[f] || 0));
      if (t) e[f] = Math.abs(x[f] || 0) >= Math.abs(y[f] || 0) ? x[f] : y[f];
    }
    if (x.chat || y.chat) e.chat = (Math.abs(x.asked || 0) >= Math.abs(y.asked || 0) ? x.chat : y.chat) || x.chat || y.chat;
    s[k] = e;
  }
  return { v: 1, s };
}
/** Forgets marks for editions that have left the archive, so the saved state never grows without end. */
export function pruneState(state, editions) {
  const ids = new Set(editions.map((e) => e.id));
  return { v: 1, s: Object.fromEntries(Object.entries(state.s).filter(([k]) => ids.has(k.split("/")[0]))) };
}
export const stable = (state) => JSON.stringify({ v: 1, s: Object.fromEntries(Object.keys(state.s).sort().map((k) => [k, state.s[k]])) });
const on = (t) => typeof t === "number" && t > 0;

/** Where the reader is in one edition. A decision stays open until the reader has sent an answer from here. */
export function progress(edition, state) {
  let reviewed = 0, decisions = 0, later = 0;
  for (const s of edition.stories) {
    const m = state.s[storyKey(edition, s)] || {};
    if (on(m.reviewed)) reviewed++;
    else if (on(m.later)) later++;
    if (s.decision && !on(m.asked)) decisions++;
  }
  const total = edition.stories.length;
  return { total, reviewed, later, decisions, done: total > 0 && reviewed === total };
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const hm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** "today at 18:00", "tomorrow at 05:00", "yesterday at 18:00" or "Friday 19 December at 05:00". */
export function when(at, now) {
  const d = new Date(at);
  if (!at || isNaN(d)) return "";
  const days = Math.round((dayStart(d) - dayStart(now)) / 86400000);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${day} at ${hm(d)}`;
}
export const editionTitle = (e) => (e.kind === "morning" ? "Morning Brief" : "Evening Brief");
export function editionDate(e) {
  const d = new Date(e.publishedAt);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
/** Says plainly when the brief can't see everything, so "caught up" is never claimed over a gap. */
export function coverage(edition) {
  const bad = edition.sourceCoverage.filter((c) => c.status !== "ok");
  return { all: edition.sourceCoverage, bad, gap: bad.some((c) => c.status === "unavailable" || c.status === "stale") };
}

const PALETTE = ["#1e9bf5", "#ff9a1a", "#ffd633", "#2fc46b", "#f0338a", "#19b59a", "#8e6bf2", "#f25a3c"];
/** Who a story belongs to and its colour: the room the work lives in, else the agent, else the category. */
export function owner(story) {
  const ask = story.ask || {};
  const key = story.agent || ask.agent || "", name = story.agentName || ask.agentName || "", room = story.room || ask.chatName || "";
  const seed = room || key || story.category;
  let n = 0;
  for (let i = 0; i < seed.length; i++) n = (n * 31 + seed.charCodeAt(i)) >>> 0;
  return { key, name, room, color: story.color || PALETTE[n % PALETTE.length] };
}
/** One colour per room within an edition: two different rooms never share one while the palette lasts. */
export function colours(edition) {
  const bySeed = new Map(), out = {};
  for (const s of edition.stories) {
    const o = owner(s), seed = o.room || o.key || s.category;
    if (!s.color && !bySeed.has(seed)) {
      let i = PALETTE.indexOf(o.color);
      const used = new Set(bySeed.values());
      for (let n = 0; n < PALETTE.length && used.has(PALETTE[i]); n++) i = (i + 1) % PALETTE.length;
      bySeed.set(seed, PALETTE[i]);
    }
    out[s.id] = s.color || bySeed.get(seed);
  }
  return out;
}
/** Black or white, whichever reads on the colour. */
export function onColor(hexColor) {
  const v = parseInt(hexColor.slice(1), 16), r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111111" : "#ffffff";
}
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lum = (c) => rgb(c).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** The story's colour as text: nudged darker on light, lighter on dark, only as far as it takes to read well. */
export function inkColor(color, dark) {
  const end = dark ? 255 : 0, ground = dark ? "#2b2b2b" : "#f0f0f0";
  let out = color;
  for (let t = 0.05; contrast(out, ground) < 4.5 && t < 1; t += 0.05) out = `#${rgb(color).map((v) => Math.round(v + (end - v) * t).toString(16).padStart(2, "0")).join("")}`;
  return out;
}
/** Whether Workrooms is showing its dark theme: the page's own colour scheme, else how light its text is. */
export function isDark(doc, view) {
  const css = view.getComputedStyle(doc.documentElement), scheme = (css.colorScheme || "").trim();
  if (scheme === "dark" || scheme === "light") return scheme === "dark";
  const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(view.getComputedStyle(doc.body).color || "");
  return m ? (m[1] * 299 + m[2] * 587 + m[3] * 114) / 1000 > 128 : false;
}
/** The little icons under a headline: what kind of material the story holds. */
export function glyphs(story) {
  const out = [];
  if (story.decision) out.push("decision");
  if (story.atoms.some((a) => a.type === "metric")) out.push("number");
  if (story.atoms.some((a) => a.type === "quote" || a.type === "note")) out.push("quote");
  if (story.evidence.some((e) => e.chat)) out.push("chat");
  if (story.evidence.some((e) => e.url) || story.atoms.some((a) => a.type === "link" || a.type === "artifact")) out.push("link");
  if (story.carryOver) out.push("carried");
  return out;
}
/** "Alden Group chat, GitHub + 1 more" */
export function sources(story) {
  const all = [...new Set(story.evidence.map((e) => e.source).filter(Boolean))];
  return all.slice(0, 2).join(", ") + (all.length > 2 ? ` + ${all.length - 2} more` : "");
}

const read = () => { try { return parseState(localStorage.getItem(KEY) || ""); } catch { return emptyState(); } };
const write = (x) => { try { localStorage.setItem(KEY, stable(x)); } catch {} };

const CSS = `
.tb{--bg:#fff;--fg:#111;--body:rgba(0,0,0,.76);--dim:rgba(0,0,0,.6);--line:rgba(0,0,0,.13);--edge:rgba(0,0,0,.3);--hover:rgba(0,0,0,.035);--tint:9%;--err:#b3261e;height:100%;overflow:auto;background:transparent;color:var(--fg);outline:none;font-family:"Helvetica Neue",Helvetica,-apple-system,"Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
.tb.dark{--bg:#000;--fg:#fff;--body:rgba(255,255,255,.8);--dim:rgba(255,255,255,.56);--line:rgba(255,255,255,.15);--edge:rgba(255,255,255,.36);--hover:rgba(255,255,255,.05);--tint:13%;--err:#ff7a6b}
.tb *{box-sizing:border-box}
:where(.tb) button{margin:0;border:0;border-radius:0;padding:0;background:none;box-shadow:none;color:inherit;font:inherit;letter-spacing:inherit;text-align:center;cursor:pointer}
:where(.tb) :is(h1,h2,h3,p){margin:0;font-family:inherit;line-height:inherit;letter-spacing:inherit}
.tb-in{max-width:720px;margin:0 auto;padding:28px 16px 96px}
.tb-in.wide{max-width:980px}
.tb-kick{font-size:14.5px;color:var(--dim);margin:0 0 20px}
.tb-kick select{appearance:none;-webkit-appearance:none;font:inherit;color:inherit;cursor:pointer;border:0;border-radius:0;box-shadow:none;outline-offset:4px;max-width:100%;margin:0;padding:0 20px 0 0;background:linear-gradient(45deg,transparent 50%,currentColor 50%) right 6px center/5px 5px no-repeat,linear-gradient(-45deg,transparent 50%,currentColor 50%) right 1px center/5px 5px no-repeat}
.tb-kick select:hover{color:var(--fg)}
.tb-kick option{color:#111;background:#fff}
.tb-h1{color:inherit;font-size:54px;line-height:1.08;font-weight:300;letter-spacing:-.022em;margin:0 0 18px}
.tb-sub{font-size:14.5px;color:var(--dim);margin:0}
.tb-warn{font-size:13px;line-height:1.65;color:var(--dim);text-align:center;text-wrap:balance;max-width:560px;margin:56px auto 0}
.tb-list{list-style:none;margin:72px 0 0;padding:0}
.tb-list li + li{border-top:1px solid var(--line)}
.tb-list li:first-child .tb-row{padding-top:0}
.tb-row{display:grid;text-align:left;grid-template-columns:56px minmax(0,1fr) 40px;width:100%;padding:48px 0}
.tb-row::after{content:"";justify-self:end;align-self:center;width:10px;height:10px;border:solid var(--ink);border-width:1.5px 1.5px 0 0;transform:translateX(-8px) rotate(45deg);opacity:0;transition:opacity .2s ease,transform .2s ease}
.tb-row:hover::after,.tb-row:focus-visible::after{opacity:1;transform:translateX(-2px) rotate(45deg)}
.tb-row:focus-visible,.tb-dot:focus-visible,.tb-more:focus-visible,.tb-btn:focus-visible,.tb-link:focus-visible,.tb-a:focus-visible{outline:2px solid var(--fg);outline-offset:3px}
.tb-n{width:28px;height:28px;border-radius:99px;border:1.5px solid var(--ink);color:var(--ink);display:flex;align-items:center;justify-content:center;font-size:13.5px;font-weight:500;margin-top:1px}
.tb-n.rev{background:var(--c);border-color:var(--c);color:var(--on)}
.tb-cat{display:block;font-size:15px;line-height:1.4;font-weight:500;color:var(--ink);margin:4px 0 12px}
.tb-cat em{font-style:normal;color:var(--dim);font-weight:400}
.tb-row b{display:block;font-size:30px;line-height:1.28;font-weight:300;letter-spacing:-.01em;text-wrap:pretty}
.tb-src{display:block;font-size:14px;line-height:1.5;color:var(--dim);margin:14px 0 20px}
.tb-ics{display:flex;gap:10px}
.tb-ic{width:24px;height:24px;border-radius:99px;border:1px solid var(--edge);display:flex;align-items:center;justify-content:center;color:var(--dim)}
.tb-ic.hot{border-color:var(--ink);color:var(--ink)}
.tb-ic svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.tb-ring{position:relative;width:300px;height:300px;margin:64px auto 0}
.tb-dot{position:absolute;width:32px;height:32px;margin:-16px 0 0 -16px;border-radius:99px;border:1.5px solid var(--edge);background:transparent;color:var(--dim);font:inherit;font-size:13.5px;font-weight:500;cursor:pointer;padding:0;transition:transform .15s ease,background .2s ease}
.tb-dot:hover{transform:scale(1.14)}
.tb-dot.rev{background:var(--c);border-color:var(--c);color:var(--on)}
.tb-mid{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none}
.tb-mid span{font-size:15px;color:var(--body)}
.tb-count{font-size:42px;line-height:1.1;font-weight:200;color:var(--fg);margin:4px 0 0}
.tb-done{text-align:center;margin:22px 0 0;animation:tb-in .3s ease}
.tb-done h2{font-family:inherit;color:inherit;font-size:26px;font-weight:300;margin:0 0 8px}
.tb-done p,.tb-foot{font-size:14px;line-height:1.5;color:var(--dim);margin:0}
.tb-foot{text-align:center;margin-top:28px}
.tb-foot b{font-weight:500;color:var(--body)}
.tb-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 30px}
.tb-link{border:0;background:none;color:var(--dim);font:inherit;font-size:14.5px;cursor:pointer;padding:6px 0}
.tb-link:hover{color:var(--fg)}
.tb-card{margin:0 0 56px;scroll-margin-top:28px;animation:tb-in .3s ease both}
.tb-split{display:grid;grid-template-columns:1.25fr 1fr;min-height:440px;border-radius:30px;overflow:hidden;background:color-mix(in srgb,var(--c) var(--tint),transparent)}
.tb-left{display:flex;flex-direction:column;padding:56px 52px 46px 56px}
.tb-left .tb-cat{margin:0 0 18px;font-size:15px}
.tb-left h2{font-family:inherit;color:inherit;font-size:36px;line-height:1.2;font-weight:300;letter-spacing:-.012em;margin:0 0 22px;text-wrap:pretty}
.tb-left p{font-size:17px;line-height:1.6;margin:0;color:var(--body);max-width:32em}
.tb-more{display:inline-flex;align-items:center;gap:10px;margin-top:auto;padding:34px 0 0;border:0;background:none;color:var(--ink);font:inherit;font-size:15px;cursor:pointer;align-self:flex-start}
.tb-more i{position:relative;width:26px;height:26px;border-radius:99px;border:1.5px solid var(--ink)}
.tb-more i::before,.tb-more i::after{content:"";position:absolute;left:50%;top:50%;width:11px;height:1.5px;margin:-.75px 0 0 -5.5px;background:var(--ink)}
.tb-more i::after{transform:rotate(90deg)}
.tb-more[aria-expanded=true] i::after{display:none}
.tb-right{background:var(--c);color:var(--on);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:28px;text-align:center;position:relative}
.tb-num{position:absolute;top:24px;right:26px;width:30px;height:30px;border-radius:99px;border:1.5px solid currentColor;display:flex;align-items:center;justify-content:center;font-size:13.5px;font-weight:500;opacity:.85}
.tb-av{flex:none;width:124px;height:124px;border-radius:29px;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:46px;font-weight:300;color:#111;box-shadow:0 10px 30px rgba(0,0,0,.16)}
.tb-av img{width:100%;height:100%;object-fit:cover;display:block}
.tb-who{font-size:15px;font-weight:500;line-height:1.4}
.tb-who small{display:block;font-size:13.5px;font-weight:400;opacity:.8}
.tb-open{max-width:640px;margin:0 auto;padding:64px 0 72px;animation:tb-in .25s ease}
.tb-sec{padding:0 0 48px}
.tb-sec + .tb-sec{border-top:1px solid var(--line);padding-top:44px}
.tb-sec:last-child{padding-bottom:0}
.tb-h{font-family:inherit;font-size:15px;line-height:1.4;font-weight:500;color:var(--ink);margin:0 0 16px}
.tb-why{font-size:22px;line-height:1.58;font-weight:300;margin:0;color:var(--fg);text-wrap:pretty}
.tb-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:40px 36px}
.tb-metric b{display:block;font-size:60px;line-height:1;font-weight:200;letter-spacing:-.03em;color:var(--ink);margin:0 0 14px}
.tb-metric b small{font-size:.42em;font-weight:300;letter-spacing:0;margin-left:.28em}
.tb-metric span{display:block;font-size:15px;line-height:1.5;color:var(--body)}
.tb-metric span + span{color:var(--dim)}
.tb-quote{margin:0;padding:0;border:0;background:none;color:var(--fg);font-size:26px;line-height:1.45;font-weight:300;text-wrap:pretty}
.tb-quote + .tb-quote{margin-top:36px}
.tb-quote.note{font-size:18px;line-height:1.65;font-weight:400;color:var(--body)}
.tb-quote small{display:block;margin-top:14px;font-size:14px;font-weight:400;line-height:1.5;color:var(--dim)}
.tb-ev{list-style:none;margin:0;padding:0}
.tb-ev li{display:flex;gap:28px;align-items:baseline;justify-content:space-between;padding:20px 0;border-bottom:1px solid var(--line);font-size:16px;line-height:1.55;color:var(--body)}
.tb-ev li:first-child{padding-top:4px}
.tb-ev li:last-child{border-bottom:0;padding-bottom:0}
.tb-ev small{display:block;margin-top:5px;font-size:13.5px;color:var(--dim)}
.tb-a{flex:none;border:0;background:none;font:inherit;font-size:15px;color:var(--ink);text-decoration:none;cursor:pointer;padding:0}
.tb-a:hover{text-decoration:underline;text-underline-offset:3px}
.tb-links{margin:0;font-size:16px;line-height:1.5}
.tb-links + .tb-links{margin-top:14px}
.tb-dec{margin:0;font-size:28px;line-height:1.36;font-weight:300;letter-spacing:-.005em;text-wrap:pretty}
.tb-due{margin:14px 0 0;font-size:14.5px;color:var(--dim)}
.tb-to{font-size:15px;line-height:1.55;margin:28px 0 14px;color:var(--dim)}
.tb-to b{font-weight:500;color:var(--fg)}
.tb-edit{display:block;width:100%;min-height:210px;resize:vertical;border-radius:16px;border:1px solid var(--edge);background:var(--hover);color:var(--fg);font:inherit;font-size:16px;line-height:1.6;padding:18px 20px;margin:0 0 16px}
.tb-acts{display:flex;flex-wrap:wrap;gap:12px;margin:30px 0 0}
.tb-acts:first-child{margin-top:0}
.tb-btn{flex:0 1 auto;min-height:44px;border-radius:999px;border:1px solid var(--edge);background:transparent;color:var(--fg);font:inherit;font-size:15px;font-weight:500;cursor:pointer;padding:9px 24px}
.tb-btn:hover:not(:disabled){background:var(--hover)}
.tb-btn:disabled{opacity:.5;cursor:default}
.tb-btn.go{background:var(--c,var(--fg));color:var(--on,var(--bg));border-color:transparent}
.tb-btn.go:hover:not(:disabled){background:var(--c,var(--fg));opacity:.88}
.tb-note{font-size:13.5px;line-height:1.55;color:var(--dim);margin:18px 0 0}
.tb-err{font-size:14px;line-height:1.5;margin:14px 0 0;color:var(--err)}
.tb-empty{text-align:center;color:var(--dim);font-size:16px;line-height:1.5;padding:60px 0}
@keyframes tb-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (max-width:720px){.tb-in{padding:32px 18px 64px}.tb-h1{font-size:40px}.tb-list{margin-top:52px}.tb-row{grid-template-columns:44px minmax(0,1fr);padding:36px 0}.tb-row::after{display:none}.tb-row b{font-size:24px}.tb-split{grid-template-columns:1fr;min-height:0;border-radius:24px}.tb-right{order:-1;flex-direction:row;justify-content:flex-start;text-align:left;padding:20px 26px}.tb-av{width:60px;height:60px;border-radius:15px;font-size:24px}.tb-num{top:50%;margin-top:-15px}.tb-left{padding:32px 26px 30px}.tb-left h2{font-size:28px}.tb-left p{font-size:16px}.tb-open{padding:44px 8px 52px}.tb-sec{padding-bottom:36px}.tb-sec + .tb-sec{padding-top:34px}.tb-why{font-size:19px}.tb-quote{font-size:22px}.tb-dec{font-size:24px}.tb-metric b{font-size:50px}.tb-btn{flex:1 1 140px}}
@media (prefers-reduced-motion:reduce){.tb-card,.tb-done,.tb-open{animation:none}.tb-dot,.tb-row::after{transition:none}}
`;

const ICONS = {
  decision: ["Needs your decision", "M8 2.5 13.5 8 8 13.5 2.5 8Z"],
  number: ["Has numbers", "M2.5 11 6 7l3 2.5 4.5-6"],
  quote: ["Has a quote or note", "M3 4h10v6.5H7.5L5 13v-2.5H3Z"],
  chat: ["From an agent chat", "M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2ZM5.5 6.2h5M5.5 8.2h3"],
  link: ["Has links", "M6 10 10 6M6.5 4.5h5v5M4.5 6.5v5h5"],
  carried: ["Carried over from an earlier edition", "M13 8a5 5 0 1 1-1.6-3.7M13 3v2.5h-2.5"],
};

export function apply(ctx) {
  const React = ctx.react;
  const h = React.createElement;
  const { useState, useEffect, useRef, useCallback } = React;

  function openChat(snap, id) {
    return ctx.navigation.open({ version: 1, kind: "conversation", scope: { communityOrigin: snap.origin, viewer: snap.viewer }, channelId: id });
  }

  /** Posts the reader's prompt where the work lives: the story's own chat, or a new chat with the assistant. */
  async function send(snap, story, prompt) {
    if (snap.status !== "ready") throw new Error("Workrooms isn't connected yet.");
    const s = snap.session, ask = story.ask, to = ask.agent || AGENT;
    if (ask.chat) {
      const list = s.channels.list();
      if (list.status === "ready" && !list.channels.some((c) => c.id === ask.chat)) throw new Error("That chat isn't in your list any more.");
      if (ask.thread && typeof s.messages.reply === "function") s.messages.reply(ask.chat, ask.thread, prompt, [to]);
      else s.messages.send(ask.chat, prompt, [to]);
      return ask.chat;
    }
    const id = crypto.randomUUID();
    const { ready } = s.channelWrites.start(id, story.headline.slice(0, 110), [to], undefined, true);
    await ready;
    s.messages.send(id, prompt, [to]);
    return id;
  }

  const tone = (story, edition, dark) => { const c = (edition && colours(edition)[story.id]) || owner(story).color; return { "--c": c, "--on": onColor(c), "--ink": inkColor(c, dark) }; };
  /** Follows the Workrooms light or dark setting, and changes with it while the page is open. */
  function useDark() {
    const look = () => { try { return isDark(document, window); } catch { return false; } };
    const [dark, setDark] = useState(look);
    useEffect(() => {
      const check = () => setDark(look());
      check();
      const seen = new MutationObserver(check);
      for (const el of [document.documentElement, document.body]) seen.observe(el, { attributes: true });
      return () => seen.disconnect();
    }, []);
    return dark;
  }
  const Icon = ({ name, hot }) => h("span", { className: `tb-ic${hot ? " hot" : ""}`, title: ICONS[name][0], role: "img", "aria-label": ICONS[name][0] }, h("svg", { viewBox: "0 0 16 16", "aria-hidden": true }, h("path", { d: ICONS[name][1] })));

  /** The agent's own picture when Workrooms has one, else their initial on white. */
  function Avatar({ snap, who }) {
    const [src, setSrc] = useState("");
    useEffect(() => {
      setSrc("");
      const p = snap.status === "ready" && who.key ? snap.session.profiles : null;
      if (!p || typeof p.snapshot !== "function") return undefined;
      const look = () => { try { const pic = (p.snapshot().get(who.key) || {}).picture; setSrc(typeof pic === "string" && /^https:\/\//.test(pic) ? pic : ""); } catch {} };
      look();
      try { if (typeof p.ensure === "function") Promise.resolve(p.ensure([who.key])).catch(() => {}); } catch {}
      try { return typeof p.subscribe === "function" ? p.subscribe(look) : undefined; } catch { return undefined; }
    }, [snap.status, snap.session, who.key]);
    const label = who.name || who.room || "";
    return h("div", { className: "tb-av", "aria-hidden": true }, src ? h("img", { src, alt: "", onError: () => setSrc("") }) : (label.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1) || "•").toUpperCase());
  }

  function Ask({ story, mark, snap, onAsked }) {
    const ask = story.ask;
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(ask.prompt);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const box = useRef(null);
    useEffect(() => { if (editing && box.current) { box.current.focus(); box.current.setSelectionRange(text.length, text.length); } }, [editing]);
    const fail = (e) => setError(String((e && e.message) || e));
    const chat = ask.chat || mark.chat;
    const who = ask.agentName || (ask.agent ? "the agent on it" : "your assistant");
    const go = async () => {
      if (busy || !text.trim()) return;
      setBusy(true); setError("");
      try { const id = await send(snap, story, text.trim()); onAsked(id); setEditing(false); await openChat(snap, id); } catch (e) { fail(e); } finally { setBusy(false); }
    };
    return h(React.Fragment, null,
      editing
        ? h(React.Fragment, null,
            h("p", { className: "tb-to" }, ask.chat ? h(React.Fragment, null, "Goes to ", h("b", null, who), ask.chatName ? h(React.Fragment, null, " in ", h("b", null, ask.chatName)) : " in the chat where this work lives", ". Nothing is sent until you press Send.") : h(React.Fragment, null, "Starts a new chat with ", h("b", null, who), ".")),
            h("textarea", { ref: box, className: "tb-edit", value: text, "aria-label": "The message to send", disabled: busy, onChange: (e) => setText(e.target.value), onKeyDown: (e) => { e.stopPropagation(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go(); if (e.key === "Escape") setEditing(false); } }),
            h("div", { className: "tb-acts", style: { marginTop: 0 } },
              h("button", { type: "button", className: "tb-btn go", disabled: busy || !text.trim(), onClick: go }, busy ? "Sending…" : "Send"),
              h("button", { type: "button", className: "tb-btn", disabled: busy, onClick: () => { setEditing(false); setText(ask.prompt); setError(""); } }, "Cancel")))
        : h("div", { className: "tb-acts" },
            h("button", { type: "button", className: `tb-btn${on(mark.asked) ? "" : " go"}`, onClick: () => { setError(""); setEditing(true); } }, on(mark.asked) ? "Send another message" : ask.label || `Ask ${who}`),
            chat && h("button", { type: "button", className: "tb-btn", onClick: () => openChat(snap, chat).catch(fail) }, on(mark.asked) ? "Continue in the chat" : "Open the chat")),
      error && h("p", { className: "tb-err", role: "alert" }, error));
  }

  /** One story as a split card: the words on the left, the colour and face of whoever owns the work on the right. */
  function Card({ edition, index, open, toggle, state, snap, setMark, next, dark }) {
    const story = edition.stories[index], key = storyKey(edition, story), m = state.s[key] || {};
    const who = owner(story), reviewed = on(m.reviewed);
    const metrics = story.atoms.filter((a) => a.type === "metric"), quotes = story.atoms.filter((a) => a.type === "quote" || a.type === "note"), links = story.atoms.filter((a) => a.type === "link" || a.type === "artifact");
    const byId = Object.fromEntries(story.evidence.map((e) => [e.id, e]));
    const flags = [story.decision ? (on(m.asked) ? "Answer sent" : "Decision needed") : "", story.priority === "urgent" ? "Urgent" : "", story.carryOver ? "Carried over" : "", reviewed ? "Reviewed" : on(m.later) ? "Review later" : ""].filter(Boolean);
    return h("article", { className: "tb-card", id: `tb-${story.id}`, style: tone(story, edition, dark), "aria-label": story.headline },
      h("div", { className: "tb-split" },
        h("div", { className: "tb-left" },
          h("span", { className: "tb-cat" }, story.category, flags.length > 0 && h("em", null, ` · ${flags.join(" · ")}`)),
          h("h2", null, story.headline),
          h("p", null, story.summary),
          h("button", { type: "button", className: "tb-more", "aria-expanded": open, onClick: toggle }, h("i", { "aria-hidden": true }), open ? "Less" : "More")),
        h("div", { className: "tb-right" },
          h("span", { className: "tb-num", "aria-hidden": true }, reviewed ? "✓" : index + 1),
          h(Avatar, { snap, who }),
          (who.name || who.room) && h("div", { className: "tb-who" }, who.name || who.room, who.name && who.room && h("small", null, who.room)))),
      open && h("div", { className: "tb-open" },
        story.significance && h("section", { className: "tb-sec" }, h("h3", { className: "tb-h" }, "Why it matters"), h("p", { className: "tb-why" }, story.significance)),
        metrics.length > 0 && h("section", { className: "tb-sec tb-metrics" }, metrics.map((a, i) => h("div", { className: "tb-metric", key: i },
          h("b", null, a.value.toLocaleString(), a.unit && (a.unit.length <= 1 ? a.unit : h("small", null, a.unit))),
          h("span", null, a.label, a.period ? ` · ${a.period}` : ""),
          a.baseline !== null && h("span", null, `was ${a.baseline.toLocaleString()}${a.baselinePeriod ? ` (${a.baselinePeriod})` : ""}`)))),
        quotes.length > 0 && h("section", { className: "tb-sec" }, quotes.map((a, i) => h("blockquote", { className: `tb-quote${a.type === "note" ? " note" : ""}`, key: i }, a.type === "quote" ? `“${a.text}”` : a.text, a.evidenceIds[0] && byId[a.evidenceIds[0]] ? h("small", null, byId[a.evidenceIds[0]].source) : null))),
        links.length > 0 && h("section", { className: "tb-sec" }, links.map((a, i) => h("p", { className: "tb-links", key: i }, h("a", { className: "tb-a", href: a.url, target: "_blank", rel: "noreferrer" }, a.label, " ↗")))),
        (story.decision || story.ask) && h("section", { className: "tb-sec" },
          story.decision && h(React.Fragment, null,
            h("h3", { className: "tb-h" }, "Your decision"),
            h("p", { className: "tb-dec" }, story.decision.question),
            story.decision.due && h("p", { className: "tb-due" }, `Due ${story.decision.due}`)),
          story.ask && h(Ask, { story, mark: m, snap, onAsked: (chat) => setMark(key, { asked: Date.now(), chat }) })),
        story.evidence.length > 0 && h("section", { className: "tb-sec" },
          h("h3", { className: "tb-h" }, "Where this comes from"),
          h("ul", { className: "tb-ev" }, story.evidence.map((e) => h("li", { key: e.id },
            h("div", null, e.excerpt || e.source, h("small", null, [e.excerpt ? e.source : "", e.occurredAt ? when(e.occurredAt, new Date()) : ""].filter(Boolean).join(" · "))),
            e.url ? h("a", { className: "tb-a", href: e.url, target: "_blank", rel: "noreferrer" }, "Open ↗") : e.chat ? h("button", { type: "button", className: "tb-a", onClick: () => openChat(snap, e.chat).catch(() => {}) }, "Open chat") : null)))),
        h("section", { className: "tb-sec" },
          h("div", { className: "tb-acts" },
            reviewed
              ? h("button", { type: "button", className: "tb-btn", onClick: () => setMark(key, { reviewed: -Date.now() }) }, "✓ Reviewed · undo")
              : h("button", { type: "button", className: `tb-btn${story.ask && !on(m.asked) ? "" : " go"}`, onClick: () => { setMark(key, { reviewed: Date.now(), later: -Date.now() }); next(); } }, "Mark reviewed"),
            !reviewed && h("button", { type: "button", className: "tb-btn", onClick: () => { setMark(key, { later: Date.now() }); next(); } }, "Review later")),
          story.decision && h("p", { className: "tb-note" }, "Marking this reviewed only says you've read it. It doesn't answer, approve or close anything."))));
  }

  function Brief() {
    const dark = useDark();
    const [snap, setSnap] = useState(() => ctx.relay.snapshot());
    useEffect(() => ctx.relay.subscribe(() => setSnap(ctx.relay.snapshot())), []);
    const [brief, setBrief] = useState(null);
    const [error, setError] = useState("");
    const [state, setState] = useState(read);
    const [editionId, setEditionId] = useState(null);
    const [view, setView] = useState({ cards: false, open: -1 });
    const live = useRef({ state, snap });
    live.current = { state, snap };
    const root = useRef(null);
    const timer = useRef(null);
    const ready = snap.status === "ready";

    // The reader's marks: kept on the device at once, then merged into the shared copy.
    const push = useCallback(async () => {
      const { snap: sn } = live.current;
      if (sn.status !== "ready") return;
      try {
        const head = await sn.session.canvas.read(STATE);
        const merged = mergeState(live.current.state, head ? parseState(head.content) : emptyState());
        if (stable(merged) !== stable(live.current.state)) { write(merged); setState(merged); }
        if (!head || stable(parseState(head.content)) !== stable(merged)) await sn.session.canvas.save(STATE, stable(merged), head ? head.id : undefined);
      } catch { clearTimeout(timer.current); timer.current = setTimeout(push, 15000); }
    }, []);
    const mark = useCallback((key, change) => {
      setState((cur) => { const next = { v: 1, s: { ...cur.s, [key]: { ...(cur.s[key] || {}), ...change } } }; write(next); return next; });
      clearTimeout(timer.current); timer.current = setTimeout(push, 1500);
    }, [push]);
    useEffect(() => () => clearTimeout(timer.current), []);

    useEffect(() => {
      if (!ready) return undefined;
      let gone = false, rev = null;
      const load = async () => {
        try {
          const [c, st] = await Promise.all([snap.session.canvas.read(EDITIONS), snap.session.canvas.read(STATE).catch(() => null)]);
          if (gone) return;
          if (!c) { setBrief({ name: "", business: "", editions: [] }); rev = null; }
          else if (c.id !== rev) { rev = c.id; setBrief(parseBrief(c.content)); }
          if (st) setState((cur) => { const m = mergeState(cur, parseState(st.content)); if (stable(m) === stable(cur)) return cur; write(m); return m; });
          setError("");
        } catch (e) { if (!gone) setError(String((e && e.message) || e)); }
      };
      load();
      const tick = () => document.visibilityState !== "hidden" && load();
      const t = setInterval(tick, POLL_MS);
      window.addEventListener("focus", tick);
      return () => { gone = true; clearInterval(t); window.removeEventListener("focus", tick); };
    }, [ready, snap.session]);
    useEffect(() => {
      if (!brief || !brief.editions.length) return;
      const p = pruneState(state, brief.editions);
      if (stable(p) !== stable(state)) { write(p); setState(p); }
    }, [brief]);

    const editions = brief ? brief.editions : [];
    const edition = editions.find((e) => e.id === editionId) || editions[0] || null;
    const now = new Date();
    const calm = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
    const reveal = (id) => setTimeout(() => { const el = root.current && root.current.querySelector(`#tb-${CSS_ESC(id)}`); if (el) el.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" }); }, 30);
    const go = (i) => { setView({ cards: true, open: i }); if (root.current) root.current.focus({ preventScroll: true }); if (edition && edition.stories[i]) reveal(edition.stories[i].id); };
    const back = () => { setView({ cards: false, open: -1 }); if (root.current) root.current.scrollTop = 0; };
    const story = edition && view.cards && view.open >= 0 ? edition.stories[view.open] : null;
    // Opening a story is "seen". It is never "reviewed": that takes the reader's own click.
    useEffect(() => { if (edition && story) { const k = storyKey(edition, story); if (!on((live.current.state.s[k] || {}).seen)) mark(k, { seen: Date.now() }); } }, [edition && edition.id, story && story.id]);
    const onKey = (e) => {
      if (!edition || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
      if (view.cards && e.key === "Escape") { e.preventDefault(); back(); }
    };

    let body, wide = false;
    if (!brief) body = h("p", { className: "tb-empty" }, error ? `Couldn't load The Brief. ${error}` : ready ? "Loading the latest edition…" : "Connecting to Workrooms…");
    else if (!edition) body = h("p", { className: "tb-empty" }, "No edition has been published yet. The Brief comes out twice a day.");
    else {
      const p = progress(edition, state), cov = coverage(edition);
      const marks = (s) => state.s[storyKey(edition, s)] || {};
      const n = edition.stories.length;
      if (view.cards && n > 0) {
        wide = true;
        const after = (i) => () => { const j = edition.stories.findIndex((s, k) => k > i && !on(marks(s).reviewed) && !on(marks(s).later)); if (j >= 0) go(j); else back(); };
        body = h(React.Fragment, null,
          h("div", { className: "tb-top" },
            h("button", { type: "button", className: "tb-link", onClick: back }, "← ", editionTitle(edition)),
            h("span", { className: "tb-sub" }, `You've read ${p.reviewed} of ${p.total}`)),
          edition.stories.map((s, i) => h(Card, { key: s.id, dark, edition, index: i, open: view.open === i, toggle: () => setView({ cards: true, open: view.open === i ? -1 : i }), state, snap, setMark: mark, next: after(i) })),
          h("div", { className: "tb-acts", style: { justifyContent: "center" } }, h("button", { type: "button", className: "tb-btn", onClick: back }, "Back to the edition")));
      } else {
        const row = (s, i) => {
          const m = marks(s), rev = on(m.reviewed), src = sources(s);
          return h("li", { key: s.id }, h("button", { type: "button", className: "tb-row", style: tone(s, edition, dark), onClick: () => go(i) },
            h("span", { className: `tb-n${rev ? " rev" : ""}`, "aria-hidden": true }, i + 1),
            h("span", { style: { minWidth: 0 } },
              h("span", { className: "tb-cat" }, s.category, s.decision && h("em", null, on(m.asked) ? " · Answer sent" : " · Needs you")),
              h("b", null, s.headline),
              h("span", { className: "tb-src" }, [src, rev ? "Reviewed" : on(m.later) ? "Review later" : ""].filter(Boolean).join(" · ") || " "),
              h("span", { className: "tb-ics" }, glyphs(s).map((g) => h(Icon, { key: g, name: g, hot: g === "decision" && !on(m.asked) }))))));
        };
        const R = 118;
        body = h(React.Fragment, null,
          h("div", { className: "tb-kick" },
            editions.length > 1
              ? h("select", { "aria-label": "Edition", value: edition.id, onChange: (e) => { setEditionId(e.target.value); back(); } },
                  editions.map((e) => h("option", { key: e.id, value: e.id }, `${editionDate(e)} · ${e.kind === "morning" ? "Morning" : "Evening"}`)))
              : editionDate(edition)),
          h("h1", { className: "tb-h1" }, editionTitle(edition)),
          h("p", { className: "tb-sub" }, [edition.windowStart ? `Since ${when(edition.windowStart, now)}` : "", `Published ${when(edition.publishedAt, now)}`].filter(Boolean).join(" · ")),
          n > 0 && h("ol", { className: "tb-list" }, edition.stories.map(row)),
          n > 0 && h("div", { className: "tb-ring", role: "group", "aria-label": `You've read ${p.reviewed} of ${p.total}` },
            edition.stories.map((s, i) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2, rev = on(marks(s).reviewed); return h("button", { key: s.id, type: "button", className: `tb-dot${rev ? " rev" : ""}`, style: { ...tone(s, edition, dark), left: `${150 + R * Math.cos(a)}px`, top: `${150 + R * Math.sin(a)}px` }, title: s.headline, "aria-label": `Story ${i + 1}: ${s.headline}${rev ? " (reviewed)" : ""}`, onClick: () => go(i) }, i + 1); }),
            h("div", { className: "tb-mid" }, h("span", null, "You've read"), h("p", { className: "tb-count" }, `${p.reviewed} of ${p.total}`))),
          n === 0 && h("div", { className: "tb-done", style: { marginTop: 70 } }, h("h2", null, cov.gap ? "Nothing to report from what could be read" : "No material changes"), h("p", null, cov.gap ? "This is not an all-clear: see what wasn't read, below." : "Nothing that matters changed in this window.")),
          p.done && h("div", { className: "tb-done", role: "status" },
            h("h2", null, cov.gap ? "You've reviewed this edition" : "You're caught up."),
            h("p", null, `${p.total} ${p.total === 1 ? "update" : "updates"} reviewed`, p.decisions ? ` · ${p.decisions} ${p.decisions === 1 ? "decision" : "decisions"} outstanding` : "")),
          h("p", { className: "tb-foot" },
            !p.done && p.decisions > 0 && h(React.Fragment, null, h("b", null, `${p.decisions} ${p.decisions === 1 ? "decision needs" : "decisions need"} you`), ". "),
            edition.nextScheduledAt && edition === editions[0] && new Date(edition.nextScheduledAt) > now && `Next edition ${when(edition.nextScheduledAt, now)}.`),
          cov.bad.length > 0 && h("p", { className: "tb-warn", role: "status" }, cov.gap ? "This edition may be missing things. Not fully read: " : "Not fully read: ", cov.bad.map((c) => `${c.source} (${c.note || c.status})`).join("; "), "."),
          error && h("p", { className: "tb-err", style: { textAlign: "center" } }, `Couldn't check for a newer edition. ${error}`));
      }
    }
    return h("div", { className: `tb${dark ? " dark" : ""}`, ref: root, tabIndex: -1, onKeyDown: onKey }, h("style", null, CSS), h("div", { className: `tb-in${wide ? " wide" : ""}` }, body));
  }

  ctx.pages.register({ id: "brief", title: "The Brief", primary: true, component: Brief });
}
const CSS_ESC = (id) => id.replace(/[^\w-]/g, "\\$&");
