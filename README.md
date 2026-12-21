# The Brief (Workrooms plugin)

A finite, twice-daily digest of what changed in the business, written by your assistant. Each edition is a
short list of stories. A story says what happened, why it matters, shows where it comes from, and, where
something is waiting on you, the decision and a ready-written message to the agent who owns the work.
The front page is a numbered list with a ring that fills as you read ("You've read 3 of 6"). Opening a story
turns the edition into a stack of split cards, each in the colour of the room the work lives in, with the
picture of the agent who owns it. Mark stories reviewed as you go; at the end it says "You're caught up."

Install from GitHub in Workrooms (Settings → Plugins → Manage plugins → Add) and open **The Brief** in the sidebar.

## Where editions come from

The Canvas of one private chat holds `{ "version": 1, "name", "business", "editions": [...] }`. An edition has
`id`, `kind` (`morning` or `evening`), `windowStart`, `windowEnd`, `publishedAt`, `nextScheduledAt`,
`sourceCoverage` (`ok`, `partial`, `stale` or `unavailable` per source) and up to 10 `stories`. A story may
set `agent`, `agentName`, `room` and `color` (`#rrggbb`); otherwise these come from its `ask`. See
`tests/fixtures.mjs` for the full shape (made-up data). Anything malformed is dropped: links must be `https://`.

What you've seen, reviewed, saved for later or answered is kept in a second private chat's Canvas, so it
follows you between devices. Marking a story reviewed only records that you read it; it never answers,
approves or closes anything.

## Tests

`node --test tests/*.mjs`
