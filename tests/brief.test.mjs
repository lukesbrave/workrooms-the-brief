// node --test tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseBrief, parseState, mergeState, pruneState, progress, storyKey, when, coverage, emptyState, stable, editionTitle, inkColor, contrast, isDark } from "../plugin.js";
import { brief, morning } from "./fixtures.mjs";

const b = parseBrief(JSON.stringify(brief));
const ed = (id) => b.editions.find((e) => e.id === id);

test("editions come newest first and keep only usable stories", () => {
  assert.deepEqual(b.editions.map((e) => e.id), ["2031-03-05-evening", "2031-03-05-morning", "2031-03-04-evening", "2031-03-04-morning"]);
  assert.equal(ed("2031-03-05-morning").stories.length, 4);
  assert.equal(editionTitle(b.editions[0]), "Evening Brief");
  const bad = parseBrief(JSON.stringify({ editions: [{ ...morning, id: "x", stories: [{ id: "a", headline: "H" }, { id: "b", headline: "H", summary: "S" }, { id: "b", headline: "H2", summary: "S" }, null] }, { id: "no-kind", publishedAt: "2031-01-01T00:00:00Z" }] }));
  assert.equal(bad.editions.length, 1);
  assert.deepEqual(bad.editions[0].stories.map((s) => s.id), ["b"]);
  assert.deepEqual(parseBrief("# some text").editions, []);
});
test("no more than ten stories, and unsafe links are dropped", () => {
  const many = { ...morning, stories: Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, headline: "H", summary: "S", evidence: [{ id: "e", source: "x", url: "javascript:alert(1)" }], atoms: [{ type: "link", label: "l", url: "http://insecure.example" }], ask: { prompt: "p", chat: "nope", thread: "a".repeat(64) } })) };
  const e = parseBrief(JSON.stringify({ editions: [many] })).editions[0];
  assert.equal(e.stories.length, 10);
  assert.equal(e.stories[0].evidence[0].url, "");
  assert.equal(e.stories[0].atoms.length, 0);
  assert.equal(e.stories[0].ask.chat, ""); assert.equal(e.stories[0].ask.thread, "");
});
test("progress: reviewed is separate from seen, and a decision stays open until answered", () => {
  const e = ed("2031-03-05-morning"), st = emptyState();
  assert.deepEqual(progress(e, st), { total: 4, reviewed: 0, later: 0, decisions: 2, done: false });
  st.s[storyKey(e, e.stories[0])] = { seen: 5 };
  assert.equal(progress(e, st).reviewed, 0);
  for (const s of e.stories) st.s[storyKey(e, s)] = { reviewed: 10 };
  const p = progress(e, st);
  assert.equal(p.done, true); assert.equal(p.decisions, 2); // reviewed all, both decisions still open
  st.s[storyKey(e, e.stories[0])].asked = 11;
  assert.equal(progress(e, st).decisions, 1);
  assert.equal(progress(ed("2031-03-04-evening"), st).done, false); // an empty edition is never "caught up" by counting
});
test("marks merge by latest time, and an undo beats an older review", () => {
  const a = { v: 1, s: { "e/s": { reviewed: 100, seen: 50 } } }, c = { v: 1, s: { "e/s": { reviewed: -200 }, "e/t": { later: 5 } } };
  const m = mergeState(a, c);
  assert.equal(m.s["e/s"].reviewed, -200); assert.equal(m.s["e/s"].seen, 50); assert.equal(m.s["e/t"].later, 5);
  assert.equal(stable(mergeState(c, a)), stable(m));
  assert.deepEqual(parseState("junk"), emptyState());
  assert.deepEqual(parseState(JSON.stringify({ v: 1, s: { "bad key": { seen: 1 }, "e/s": { seen: "x", reviewed: 3 } } })).s, { "e/s": { reviewed: 3 } });
  assert.deepEqual(Object.keys(pruneState({ v: 1, s: { "2031-03-05-morning/a": { seen: 1 }, "gone/a": { seen: 1 } } }, b.editions).s), ["2031-03-05-morning/a"]);
});
test("when and coverage", () => {
  const now = new Date(2031, 2, 5, 9, 0);
  assert.equal(when(new Date(2031, 2, 5, 18, 0).toISOString(), now), "today at 18:00");
  assert.equal(when(new Date(2031, 2, 4, 18, 0).toISOString(), now), "yesterday at 18:00");
  assert.equal(when(new Date(2031, 2, 6, 5, 0).toISOString(), now), "tomorrow at 05:00");
  assert.equal(when(new Date(2031, 2, 1, 5, 0).toISOString(), now), "Saturday 1 March at 05:00");
  assert.equal(coverage(ed("2031-03-05-morning")).gap, false); // partial is shown but isn't a gap
  assert.equal(coverage(ed("2031-03-04-morning")).gap, true);
});

test("stories take the colour of their room, and rooms in one edition do not share a colour", async () => {
  const { parseBrief, colours, owner, onColor, glyphs, sources } = await import("../plugin.js");
  const { brief } = await import("./fixtures.mjs");
  const ed = parseBrief(JSON.stringify(brief)).editions.find((e) => e.id === "2031-03-05-morning");
  const c = colours(ed);
  assert.equal(new Set(Object.values(c)).size, new Set(ed.stories.map((s) => owner(s).room || owner(s).key || s.category)).size);
  assert.equal(onColor("#ffd633"), "#111111");
  assert.equal(onColor("#1e9bf5"), "#ffffff");
  assert.deepEqual(glyphs(ed.stories[0]), ["decision", "number", "chat", "link"]);
  assert.equal(sources(ed.stories[0]), "GitHub, Engineering chat");
});

test("story colours stay readable as text on light and dark", () => {
  for (const c of ["#1e9bf5", "#ff9a1a", "#ffd633", "#2fc46b", "#f0338a", "#19b59a", "#8e6bf2", "#f25a3c", "#000000", "#ffffff"]) {
    assert.ok(contrast(inkColor(c, false), "#ffffff") >= 4.5, `${c} on light`);
    assert.ok(contrast(inkColor(c, true), "#1a1a1a") >= 4.5, `${c} on dark`);
  }
});

test("light or dark comes from the app's colour scheme, else from its text colour", () => {
  const doc = { documentElement: "html", body: "body" };
  const view = (colorScheme, color) => ({ getComputedStyle: (el) => (el === "html" ? { colorScheme } : { color }) });
  assert.equal(isDark(doc, view("dark", "rgb(0, 0, 0)")), true);
  assert.equal(isDark(doc, view("light", "rgb(255, 255, 255)")), false);
  assert.equal(isDark(doc, view("normal", "rgb(238, 238, 238)")), true);
  assert.equal(isDark(doc, view("normal", "rgb(17, 17, 17)")), false);
});

test("the page paints no background of its own, so it sits on the app's in either theme", async () => {
  const code = await (await import("node:fs/promises")).readFile(new URL("../plugin.js", import.meta.url), "utf8");
  assert.match(code, /\.tb\{[^}]*background:transparent/);
  assert.doesNotMatch(code, /[;{]background:var\(--bg\)/);
});

test("the app's own button and heading styles are reset, so rows never turn into pills", async () => {
  const code = await (await import("node:fs/promises")).readFile(new URL("../plugin.js", import.meta.url), "utf8");
  assert.match(code, /:where\(\.tb\) button\{[^}]*border-radius:0/);
  assert.match(code, /:where\(\.tb\) :is\(h1,h2,h3,p\)\{/);
});
