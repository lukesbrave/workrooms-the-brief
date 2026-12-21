// Made-up editions for tests and the page harness. Nothing here is a real status of any business.
const ev = (id, source, extra = {}) => ({ id, source, occurredAt: "2031-03-04T21:10:00+08:00", ...extra });
const CHAT = "11111111-1111-4111-8111-111111111111";
export const morning = {
  id: "2031-03-05-morning", kind: "morning", windowStart: "2031-03-04T18:00:00+08:00", windowEnd: "2031-03-05T05:00:00+08:00",
  publishedAt: "2031-03-05T05:00:00+08:00", nextScheduledAt: "2031-03-05T18:00:00+08:00",
  sourceCoverage: [{ source: "Agent chats", status: "ok" }, { source: "GitHub", status: "ok" }, { source: "Sales", status: "partial", note: "orders only" }],
  stories: [
    { id: "export-fix", category: "Engineering", priority: "important", headline: "The export fix is waiting on a release decision",
      summary: "The engineering agent finished the export fix and reported its regression tests passing. It has not been released.",
      significance: "Editors hit this fault most days. The fix changes how files are saved, so it needs your go-ahead.",
      evidence: [ev("pr", "GitHub", { url: "https://github.com/example/editor/pull/12", excerpt: "PR #12: Save exports atomically" }), ev("report", "Engineering chat", { chat: CHAT, chatName: "Editor", excerpt: "All 41 regression tests pass." })],
      atoms: [{ type: "metric", label: "Regression tests passing", value: 41, unit: "", period: "last run", baseline: 38, baselinePeriod: "before the fix", evidenceIds: ["report"] }, { type: "link", label: "Pull request #12", url: "https://github.com/example/editor/pull/12", evidenceIds: ["pr"] }],
      decision: { question: "Release the export fix today, or wait for a second test on real footage?", due: "today" },
      ask: { label: "Answer the engineer", prompt: "Release the export fix: [yes, or wait for the footage test]. Tell me when it's live and what you checked. Don't change anything else.", chat: CHAT, thread: "a".repeat(64), chatName: "Editor", agent: "b".repeat(64), agentName: "Engineer" } },
    { id: "members", category: "Revenue", headline: "Membership grew by four overnight", summary: "Four members joined and none left between the two editions.",
      evidence: [ev("sync", "Member sync")], atoms: [{ type: "metric", label: "Members", value: 352, unit: "", period: "at 03:00", baseline: 348, baselinePeriod: "yesterday 15:00", evidenceIds: ["sync"] }] },
    { id: "onboarding", category: "Community", headline: "Three members asked the same setup question", summary: "Three people got stuck at the same step of setup within a day. A fix to the guide is drafted.",
      evidence: [ev("posts", "Community posts")], atoms: [{ type: "quote", text: "I can't find where the key goes.", evidenceIds: ["posts"] }] },
    { id: "video", category: "Content", headline: "The next video is ready for your review", summary: "The edit and thumbnail are finished and waiting for you to watch.", carryOver: true,
      evidence: [ev("edit", "Editing chat", { chat: CHAT, chatName: "Editing" })], decision: { question: "Is the cut ready to publish?" },
      ask: { prompt: "I've watched the cut. [Say what to change, or that it's ready.]" } },
  ],
};
export const evening = { ...morning, id: "2031-03-05-evening", kind: "evening", windowStart: "2031-03-05T05:00:00+08:00", windowEnd: "2031-03-05T18:00:00+08:00", publishedAt: "2031-03-05T18:00:00+08:00", nextScheduledAt: "2031-03-06T05:00:00+08:00",
  stories: [{ id: "released", category: "Engineering", headline: "The export fix was released at 14:10", summary: "The fix went live after your go-ahead and the first three exports since then completed.", evidence: [ev("deploy", "Deploy log")], atoms: [] }] };
export const empty = { ...morning, id: "2031-03-04-evening", kind: "evening", publishedAt: "2031-03-04T18:00:00+08:00", nextScheduledAt: "2031-03-05T05:00:00+08:00", stories: [] };
export const gap = { ...empty, id: "2031-03-04-morning", kind: "morning", publishedAt: "2031-03-04T05:00:00+08:00",
  sourceCoverage: [{ source: "Agent chats", status: "ok" }, { source: "GitHub", status: "unavailable", note: "sign-in expired" }, { source: "Sales", status: "stale", note: "last read two days ago" }] };
export const brief = { version: 1, name: "Sam", business: "Example Co", editions: [gap, empty, morning, evening] };
