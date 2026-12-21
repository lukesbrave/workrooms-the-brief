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

const read = () => { try { return parseState(localStorage.getItem(KEY) || ""); } catch { return emptyState(); } };
const write = (x) => { try { localStorage.setItem(KEY, stable(x)); } catch {} };

const CSS = `
.tb{height:100%;overflow:auto;color:var(--foreground,inherit);outline:none}
.tb-in{max-width:680px;box-sizing:border-box;margin:0 auto;padding:44px 24px 72px}
.tb-kick{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13px;color:var(--muted-foreground,inherit);margin:0 0 6px}
.tb-kick select{font:inherit;color:inherit;background:transparent;border:1px solid var(--border,rgba(128,128,128,.35));border-radius:8px;padding:2px 6px;max-width:100%}
.tb-h1{font-size:34px;line-height:1.15;font-weight:700;letter-spacing:-.01em;margin:0 0 4px}
.tb-sub{font-size:15px;color:var(--muted-foreground,inherit);margin:0 0 20px}
.tb-rail{display:flex;gap:4px;margin:0 0 6px}
.tb-seg{flex:1;height:6px;min-width:8px;border-radius:99px;border:0;padding:0;background:var(--border,rgba(128,128,128,.3));cursor:pointer;transition:background .16s ease,transform .16s ease}
.tb-seg.rev{background:var(--foreground,#111)}
.tb-seg.cur{outline:2px solid var(--foreground,#111);outline-offset:2px}
.tb-seg:focus-visible{outline:2px solid var(--ring,#4c8dff);outline-offset:2px}
.tb-count{font-size:13px;color:var(--muted-foreground,inherit);margin:0 0 26px}
.tb-lead{display:block;width:100%;box-sizing:border-box;text-align:left;font:inherit;color:inherit;cursor:pointer;border:1px solid var(--border,rgba(128,128,128,.3));border-radius:20px;background:var(--card,var(--background,transparent));padding:24px 26px;margin:0 0 10px}
.tb-lead h2{font-size:25px;line-height:1.22;font-weight:700;margin:8px 0 8px;letter-spacing:-.005em}
.tb-lead p{font-size:16px;line-height:1.5;margin:0;color:var(--muted-foreground,inherit)}
.tb-lead:hover,.tb-row:hover{background:var(--accent,rgba(128,128,128,.08))}
.tb-list{list-style:none;margin:0;padding:0}
.tb-row{display:flex;gap:16px;width:100%;box-sizing:border-box;text-align:left;font:inherit;color:inherit;cursor:pointer;border:0;border-bottom:1px solid var(--border,rgba(128,128,128,.22));background:transparent;padding:16px 10px;border-radius:10px}
.tb-n{flex:none;width:26px;height:26px;border-radius:99px;border:1.5px solid var(--border,rgba(128,128,128,.45));display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:600;color:var(--muted-foreground,inherit);margin-top:2px}
.tb-n.rev{background:var(--foreground,#111);border-color:transparent;color:var(--background,#fff)}
.tb-row b{display:block;font-size:17px;line-height:1.3;font-weight:650}
.tb-row span.s{display:block;font-size:14.5px;line-height:1.45;color:var(--muted-foreground,inherit);margin-top:3px}
.tb-meta{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted-foreground,inherit)}
.tb-tag{display:inline-flex;align-items:center;gap:5px;border-radius:99px;padding:2px 9px;border:1px solid var(--border,rgba(128,128,128,.4));font-size:11.5px;letter-spacing:.03em}
.tb-tag.dec{border-color:currentColor;color:var(--foreground,inherit)}
.tb-foot{font-size:13px;line-height:1.5;color:var(--muted-foreground,inherit);margin:26px 0 0}
.tb-foot b{font-weight:600;color:var(--foreground,inherit)}
.tb-done{border:1px solid var(--border,rgba(128,128,128,.3));border-radius:20px;padding:26px;margin:0 0 22px;text-align:center;animation:tb-in .3s ease}
.tb-done h2{font-size:24px;margin:0 0 6px}
.tb-done p{margin:0;font-size:15px;line-height:1.5;color:var(--muted-foreground,inherit)}
.tb-check{display:inline-flex;width:40px;height:40px;border-radius:99px;align-items:center;justify-content:center;background:var(--foreground,#111);color:var(--background,#fff);font-size:20px;margin:0 0 10px}
.tb-story{animation:tb-in .2s ease}
.tb-story.fwd{animation-name:tb-fwd}.tb-story.back{animation-name:tb-back}
@keyframes tb-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes tb-fwd{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}
@keyframes tb-back{from{opacity:0;transform:translateX(-18px)}to{opacity:1;transform:none}}
.tb-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 18px}
.tb-link{border:0;background:none;color:var(--muted-foreground,inherit);font:inherit;font-size:14px;cursor:pointer;padding:6px 0}
.tb-link:hover{color:var(--foreground,inherit)}
.tb-story h1{font-size:31px;line-height:1.18;font-weight:700;letter-spacing:-.01em;margin:10px 0 14px}
.tb-body{font-size:17.5px;line-height:1.6;margin:0 0 18px}
.tb-why{font-size:16px;line-height:1.55;margin:0 0 22px;padding-left:14px;border-left:3px solid var(--border,rgba(128,128,128,.4));color:var(--muted-foreground,inherit)}
.tb-why b{color:var(--foreground,inherit);font-weight:600}
.tb-h{font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted-foreground,inherit);margin:24px 0 8px}
.tb-metric{display:inline-block;vertical-align:top;margin:0 26px 12px 0}
.tb-metric b{display:block;font-size:28px;line-height:1.1;font-weight:700}
.tb-metric span{display:block;font-size:13px;line-height:1.4;color:var(--muted-foreground,inherit)}
.tb-quote{margin:0 0 12px;padding:12px 16px;border-radius:12px;background:var(--accent,rgba(128,128,128,.1));font-size:15.5px;line-height:1.5}
.tb-ev{list-style:none;margin:0;padding:0}
.tb-ev li{display:flex;gap:12px;align-items:baseline;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--border,rgba(128,128,128,.2));font-size:14.5px;line-height:1.45}
.tb-ev small{display:block;font-size:12.5px;color:var(--muted-foreground,inherit)}
.tb-ev a,.tb-ev button,.tb-a{flex:none;border:0;background:none;font:inherit;font-size:13.5px;color:var(--foreground,inherit);text-decoration:underline dotted;text-underline-offset:4px;cursor:pointer;padding:0}
.tb-dec{border:1.5px solid var(--foreground,#111);border-radius:16px;padding:18px 20px;margin:24px 0 0}
.tb-dec p{margin:6px 0 0;font-size:17px;line-height:1.45;font-weight:600}
.tb-dec small{display:block;margin-top:6px;font-size:13.5px;color:var(--muted-foreground,inherit)}
.tb-to{font-size:13.5px;line-height:1.4;margin:14px 0 10px;color:var(--muted-foreground,inherit)}
.tb-to b{font-weight:600;color:var(--foreground,inherit)}
.tb-edit{width:100%;box-sizing:border-box;min-height:200px;resize:vertical;border-radius:14px;border:1px solid var(--border,rgba(128,128,128,.4));background:var(--background,transparent);color:inherit;font:inherit;font-size:15px;line-height:1.5;padding:12px 14px;margin:0 0 10px}
.tb-acts{display:flex;flex-wrap:wrap;gap:10px;margin:22px 0 0}
.tb-btn{flex:1 1 160px;min-height:44px;border-radius:999px;border:1px solid var(--border,rgba(128,128,128,.4));background:transparent;color:inherit;font:inherit;font-size:15px;font-weight:600;cursor:pointer;padding:9px 18px}
.tb-btn:hover:not(:disabled){background:var(--accent,rgba(128,128,128,.12))}
.tb-btn:disabled{opacity:.5;cursor:default}
.tb-btn.go{background:var(--foreground,#111);color:var(--background,#fff);border-color:transparent}
.tb-btn.go:hover:not(:disabled){background:var(--foreground,#111);opacity:.88}
.tb-nav{display:flex;justify-content:space-between;gap:12px;margin:30px 0 0;padding-top:16px;border-top:1px solid var(--border,rgba(128,128,128,.22))}
.tb-err{font-size:13.5px;margin:10px 0 0;color:var(--destructive,#c0392b)}
.tb-warn{font-size:13.5px;line-height:1.45;border:1px solid var(--border,rgba(128,128,128,.4));border-radius:12px;padding:10px 14px;margin:0 0 20px}
.tb-empty{text-align:center;color:var(--muted-foreground,inherit);font-size:16px;line-height:1.5;padding:40px 0}
@media (max-width:520px){.tb-in{padding:28px 16px 56px}.tb-h1{font-size:28px}.tb-story h1{font-size:25px}.tb-lead h2{font-size:21px}.tb-body{font-size:16.5px}}
@media (prefers-reduced-motion:reduce){.tb-story,.tb-done{animation:none}.tb-seg{transition:none}}
`;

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

  const Tags = ({ story, mark }) => h("div", { className: "tb-meta" },
    h("span", null, story.category),
    story.decision && h("span", { className: "tb-tag dec" }, "◆ ", on(mark.asked) ? "Answer sent" : "Decision needed"),
    story.priority === "urgent" && h("span", { className: "tb-tag" }, "! Urgent"),
    story.carryOver && h("span", { className: "tb-tag" }, "Carried over"),
    !on(mark.reviewed) && on(mark.later) && h("span", { className: "tb-tag" }, "Review later"));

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
              h("button", { type: "button", className: "tb-btn", disabled: busy, onClick: () => { setEditing(false); setText(ask.prompt); setError(""); } }, "Cancel"),
              h("button", { type: "button", className: "tb-btn go", disabled: busy || !text.trim(), onClick: go }, busy ? "Sending…" : "Send")))
        : h("div", { className: "tb-acts" },
            h("button", { type: "button", className: `tb-btn${on(mark.asked) ? "" : " go"}`, onClick: () => { setError(""); setEditing(true); } }, on(mark.asked) ? "Send another message" : ask.label || `Ask ${who}`),
            chat && h("button", { type: "button", className: "tb-btn", onClick: () => openChat(snap, chat).catch(fail) }, on(mark.asked) ? "Continue in the chat" : "Open the chat")),
      error && h("p", { className: "tb-err", role: "alert" }, error));
  }

  function Story({ edition, index, dir, state, snap, mark: setMark, go, back }) {
    const story = edition.stories[index], key = storyKey(edition, story), m = state.s[key] || {};
    const fail = () => {};
    const byId = Object.fromEntries(story.evidence.map((e) => [e.id, e]));
    const last = index === edition.stories.length - 1;
    const reviewed = on(m.reviewed);
    const next = () => (last ? back() : go(index + 1, "fwd"));
    return h("article", { className: `tb-story ${dir || ""}` },
      h("div", { className: "tb-top" },
        h("button", { type: "button", className: "tb-link", onClick: back }, "← ", editionTitle(edition)),
        h("span", { className: "tb-count", style: { margin: 0 } }, `${index + 1} of ${edition.stories.length}`)),
      h(Tags, { story, mark: m }),
      h("h1", null, story.headline),
      h("p", { className: "tb-body" }, story.summary),
      story.significance && h("p", { className: "tb-why" }, h("b", null, "Why it matters. "), story.significance),
      story.atoms.length > 0 && h("div", null,
        story.atoms.filter((a) => a.type === "metric").map((a, i) => h("div", { className: "tb-metric", key: `m${i}` },
          h("b", null, `${a.value.toLocaleString()}${a.unit ? (a.unit.length <= 1 ? a.unit : ` ${a.unit}`) : ""}`),
          h("span", null, a.label, a.period ? ` · ${a.period}` : ""),
          a.baseline !== null && h("span", null, `was ${a.baseline.toLocaleString()}${a.baselinePeriod ? ` (${a.baselinePeriod})` : ""}`))),
        story.atoms.filter((a) => a.type === "quote" || a.type === "note").map((a, i) => h("blockquote", { className: "tb-quote", key: `q${i}` }, a.type === "quote" ? `“${a.text}”` : a.text, a.evidenceIds[0] && byId[a.evidenceIds[0]] ? h("small", { style: { display: "block", marginTop: 6, opacity: 0.7 } }, byId[a.evidenceIds[0]].source) : null)),
        story.atoms.filter((a) => a.type === "link" || a.type === "artifact").map((a, i) => h("p", { key: `l${i}`, style: { margin: "0 0 8px" } }, h("a", { className: "tb-a", href: a.url, target: "_blank", rel: "noreferrer" }, a.label, " ↗")))),
      story.evidence.length > 0 && h(React.Fragment, null,
        h("h3", { className: "tb-h" }, "Where this comes from"),
        h("ul", { className: "tb-ev" }, story.evidence.map((e) => h("li", { key: e.id },
          h("div", null, e.excerpt || e.source, h("small", null, [e.excerpt ? e.source : "", e.occurredAt ? when(e.occurredAt, new Date()) : ""].filter(Boolean).join(" · "))),
          e.url ? h("a", { href: e.url, target: "_blank", rel: "noreferrer" }, "Open ↗") : e.chat ? h("button", { type: "button", onClick: () => openChat(snap, e.chat).catch(fail) }, "Open chat") : null)))),
      story.decision && h("div", { className: "tb-dec" },
        h("div", { className: "tb-meta" }, h("span", null, "◆ Your decision")),
        h("p", null, story.decision.question),
        story.decision.due && h("small", null, `Due ${story.decision.due}`)),
      story.ask && h(Ask, { story, mark: m, snap, onAsked: (chat) => setMark(key, { asked: Date.now(), chat }) }),
      h("div", { className: "tb-acts" },
        reviewed
          ? h("button", { type: "button", className: "tb-btn", onClick: () => setMark(key, { reviewed: -Date.now() }) }, "✓ Reviewed · undo")
          : h("button", { type: "button", className: `tb-btn${story.ask && !on(m.asked) ? "" : " go"}`, onClick: () => { setMark(key, { reviewed: Date.now(), later: -Date.now() }); next(); } }, "Mark reviewed"),
        !reviewed && h("button", { type: "button", className: "tb-btn", onClick: () => { setMark(key, { later: Date.now() }); next(); } }, "Review later")),
      story.decision && h("p", { className: "tb-foot", style: { marginTop: 12 } }, "Marking this reviewed only says you've read it. It doesn't answer, approve or close anything."),
      h("nav", { className: "tb-nav", "aria-label": "Stories" },
        h("button", { type: "button", className: "tb-link", disabled: index === 0, style: index === 0 ? { visibility: "hidden" } : null, onClick: () => go(index - 1, "back") }, "← Previous"),
        h("button", { type: "button", className: "tb-link", onClick: () => (last ? back() : go(index + 1, "fwd")) }, last ? "Back to the edition" : "Next →")));
  }

  function Brief() {
    const [snap, setSnap] = useState(() => ctx.relay.snapshot());
    useEffect(() => ctx.relay.subscribe(() => setSnap(ctx.relay.snapshot())), []);
    const [brief, setBrief] = useState(null);
    const [error, setError] = useState("");
    const [state, setState] = useState(read);
    const [editionId, setEditionId] = useState(null);
    const [view, setView] = useState({ story: -1, dir: "" });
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
    const go = (i, dir) => { setView({ story: i, dir }); if (root.current) { root.current.scrollTop = 0; root.current.focus({ preventScroll: true }); } };
    const back = () => { setView({ story: -1, dir: "" }); if (root.current) root.current.scrollTop = 0; };
    const story = edition && view.story >= 0 ? edition.stories[view.story] : null;
    // Opening a story is "seen". It is never "reviewed": that takes the reader's own click.
    useEffect(() => { if (edition && story) { const k = storyKey(edition, story); if (!on((live.current.state.s[k] || {}).seen)) mark(k, { seen: Date.now() }); } }, [edition && edition.id, story && story.id]);
    const onKey = (e) => {
      if (!edition || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
      if (view.story < 0) return;
      if (e.key === "ArrowRight" && view.story < edition.stories.length - 1) { e.preventDefault(); go(view.story + 1, "fwd"); }
      if (e.key === "ArrowLeft" && view.story > 0) { e.preventDefault(); go(view.story - 1, "back"); }
      if (e.key === "Escape") { e.preventDefault(); back(); }
    };

    let body;
    if (!brief) body = h("p", { className: "tb-empty" }, error ? `Couldn't load The Brief. ${error}` : ready ? "Loading the latest edition…" : "Connecting to Workrooms…");
    else if (!edition) body = h("p", { className: "tb-empty" }, "No edition has been published yet. The Brief comes out twice a day.");
    else if (story) body = h(Story, { key: story.id, edition, index: view.story, dir: view.dir, state, snap, mark, go, back });
    else {
      const p = progress(edition, state), cov = coverage(edition);
      const marks = (s) => state.s[storyKey(edition, s)] || {};
      const rail = edition.stories.length > 0 && h(React.Fragment, null,
        h("div", { className: "tb-rail", role: "group", "aria-label": `${p.reviewed} of ${p.total} stories reviewed` }, edition.stories.map((s, i) => h("button", { key: s.id, type: "button", className: `tb-seg${on(marks(s).reviewed) ? " rev" : ""}`, title: s.headline, "aria-label": `Story ${i + 1}: ${s.headline}${on(marks(s).reviewed) ? " (reviewed)" : ""}`, onClick: () => go(i, "") }))),
        h("p", { className: "tb-count" }, `${p.reviewed} of ${p.total} reviewed`, p.decisions ? ` · ${p.decisions} ${p.decisions === 1 ? "decision needs" : "decisions need"} you` : ""));
      const row = (s, i) => h("li", { key: s.id }, h("button", { type: "button", className: "tb-row", onClick: () => go(i, "") },
        h("span", { className: `tb-n${on(marks(s).reviewed) ? " rev" : ""}`, "aria-hidden": true }, on(marks(s).reviewed) ? "✓" : i + 1),
        h("span", { style: { minWidth: 0 } }, h(Tags, { story: s, mark: marks(s) }), h("b", null, s.headline), h("span", { className: "s" }, s.summary), on(marks(s).reviewed) && h("span", { className: "s", style: { fontSize: 12.5 } }, "Reviewed"))));
      const lead = edition.stories[0];
      const first = edition.stories.findIndex((s) => !on(marks(s).reviewed));
      body = h(React.Fragment, null,
        h("div", { className: "tb-kick" },
          h("span", null, editionDate(edition)),
          brief.business && h("span", null, brief.business),
          editions.length > 1 && h("select", { "aria-label": "Edition", value: edition.id, onChange: (e) => { setEditionId(e.target.value); back(); } },
            editions.map((e) => h("option", { key: e.id, value: e.id }, `${editionDate(e)} · ${e.kind === "morning" ? "Morning" : "Evening"}`)))),
        h("h1", { className: "tb-h1" }, editionTitle(edition)),
        h("p", { className: "tb-sub" }, [edition.windowStart ? `Since ${when(edition.windowStart, now)}` : "", `Published ${when(edition.publishedAt, now)}`].filter(Boolean).join(" · ")),
        cov.gap && h("p", { className: "tb-warn", role: "status" }, "Some sources couldn't be read for this edition, so it may be missing things: ", cov.bad.map((c) => `${c.source} (${c.status}${c.note ? `: ${c.note}` : ""})`).join("; "), "."),
        rail,
        edition.stories.length === 0 && h("div", { className: "tb-done" }, h("h2", null, cov.gap ? "Nothing to report from what could be read" : "No material changes"), h("p", null, cov.gap ? "This is not an all-clear: see the sources above." : "Nothing that matters changed in this window.")),
        p.done && h("div", { className: "tb-done", role: "status" },
          h("div", { className: "tb-check", "aria-hidden": true }, "✓"),
          h("h2", null, cov.gap ? "You've reviewed this edition" : "You're caught up."),
          h("p", null, `${p.total} ${p.total === 1 ? "update" : "updates"} reviewed`, p.decisions ? ` · ${p.decisions} ${p.decisions === 1 ? "decision" : "decisions"} outstanding` : ""),
          edition.nextScheduledAt && edition === editions[0] && new Date(edition.nextScheduledAt) > now && h("p", null, `Next edition: ${when(edition.nextScheduledAt, now)}`)),
        lead && h("button", { type: "button", className: "tb-lead", onClick: () => go(0, "") },
          h(Tags, { story: lead, mark: marks(lead) }), h("h2", null, lead.headline), h("p", null, lead.summary),
          on(marks(lead).reviewed) && h("p", { style: { fontSize: 12.5, marginTop: 8 } }, "✓ Reviewed")),
        edition.stories.length > 1 && h("ol", { className: "tb-list" }, edition.stories.slice(1).map((s, i) => row(s, i + 1))),
        !p.done && first >= 0 && edition.stories.length > 0 && h("div", { className: "tb-acts" }, h("button", { type: "button", className: "tb-btn go", onClick: () => go(first, "") }, p.reviewed ? "Continue reading" : "Start reading")),
        h("p", { className: "tb-foot" },
          cov.all.length > 0 && h(React.Fragment, null, h("b", null, "Read for this edition: "), cov.all.map((c) => (c.status === "ok" ? c.source : `${c.source} (${c.status})`)).join(", "), ". "),
          edition.nextScheduledAt && edition === editions[0] && !p.done && new Date(edition.nextScheduledAt) > now && `Next edition ${when(edition.nextScheduledAt, now)}.`),
        error && h("p", { className: "tb-err" }, `Couldn't check for a newer edition. ${error}`));
    }
    return h("div", { className: "tb", ref: root, tabIndex: -1, onKeyDown: onKey }, h("style", null, CSS), h("div", { className: "tb-in" }, body));
  }

  ctx.pages.register({ id: "brief", title: "The Brief", primary: true, component: Brief });
}
