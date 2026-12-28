# Changelog

## [0.6.5] — 2026-12-27

**Per-request message scans are memoized per message object.** `messageTextOf`, `messageRefOf` and `isAcpNudgeMessage` cache their result in a `WeakMap` keyed by the message object (same premise as context-manager's message cache): repeated hooks in one request drop from scanning the whole transcript every turn to scanning only new messages; a host that clones messages simply misses the cache.

**Compatibility — compression boundary notes now work with `context-manager`, not only ACP.**
`context-manager` prefixes `<acp …>m<entryId></acp>` to user/tool-result text, with an entry id
rather than ACP's sequential numeric suffix. `presence` now recognises both ref shapes. For
`context-manager` the safe ceiling is the last ref before the assistant `read` tool-call group
(or a visible summary block id `bN` when no message ref precedes it), not the read result's own ref —
compressing up to that ref would fold the body too. A body that was located once is still reported as
folded with its full path even if no safe ceiling could be computed. Legacy ACP behaviour is
unchanged.

**Fix — the startup warning fired on every session when `billion-context` was not installed.**
ACP is an optional enhancement, so a `packages` list with no BCP entry is normal (for example a
machine using another context manager). The check now treats “missing” as fine and only reports a
listed BCP entry whose directory is gone, with its own message. The startup warning also separated
“word list does not match installed skills” from the BCP case instead of merging both into one
sentence, and `packages` entries in `{ source, skills }` object form are recognized.

## [0.6.4] - 2026-12-04

**`search_skills` now returns structured results to codemode scripts.** The tool declares an
`outputSchema` and fills `structuredContent` with `{ count, hits: [{ name, description?, location,
matched }] }`; the text channel and `details.count` are unchanged. This makes
`tools.search_skills()` usable without parsing XML.

The L0 guideline now has a single source: it is registered through
`registerPromptGuidelines` instead of the tool's `promptGuidelines`. Changing the tool's exposure
to codemode no longer silently drops the rule.

## [0.6.3] - 2026-12-04

**`search_skills` now states when to reach for it.** The trigger condition moved from the description
(L1) to the tool's `promptGuidelines` (L0): before a specialized task or an improvised workflow,
prefer a matching skill; a `<skill-hint>` is only a shortcut. The description now only says what it
searches. Missing a hint no longer reads as “no skill exists”.

## [0.6.2] - 2026-12-02

**The startup warning now names the skills that have no trigger words.** It used to fire only when the
word list could not be trusted (every key orphaned, or the bundled example still in use) — installing a
new skill and forgetting to describe it produced silence. Now a skill with no curated words is itself
worth one line:

```
Warning: skill-latch: 1 个技能还没有触发词（prompt-schema-contract），请执行/skill-latch
```

Still one warning at most, still per session.

## [0.6.0] - 2026-12-02

**Config can live in your own package.** `skill-latch.json` at the root of any package you load by
path in `settings.json` now wins over `<agentDir>\skill-latch.json`. Hosted packages (`npm:` / `git:`)
are skipped on purpose: `pi update --extensions` resets them to `HEAD`, so a config kept there would
disappear on the next upgrade. `SKILL_LATCH_CONFIG` still beats both. When several path-mounted
packages carry the file, the first one in `packages` wins — no merging, no guessing.

## [0.5.4] - 2026-12-01

**Fix — `Extension error (<boundary>): turn_end could not resolve the persisted assistant entry ID`.**

Pi prints that line whenever *any* loaded extension has a `turn_end` handler and the turn ended without
a persisted assistant message — which is exactly what a one-shot slash command does. `billion-context`
and `pi-lens` both register `turn_end`, so it shows up on every real install no matter what this package
does; 0.5.3 already stopped adding to the pile, this release drops the line itself. The filter is
narrowly matched (`<boundary>)` and `turn_end could not resolve` on the same line) and wraps
`console.error` once, so a real error from any extension still prints.

## [0.5.3] - 2026-12-01

**Fix — `Extension error (<boundary>): turn_end could not resolve the persisted assistant entry ID`
in one-shot mode.** Pi reports that line whenever *any* extension has a `turn_end` handler and the
turn ended without a persisted assistant message — which is exactly what a slash command does under
`pi -p`: it injects a user message and the run ends, no assistant turn. The handler is now registered
only while something is actually pending settlement (a skill was named and not yet read) and dropped
once the slate is clear, so a fresh session — the case a new user hits with `/skill-latch` — registers
none.

## [0.5.2] - 2026-12-01

**Fix — the startup check reported a healthy `billion-context` install as broken.** The check joined
the raw `packages` entry onto the agent dir, so `npm:billion-context` resolved to
`<agentDir>/npm:billion-context`, which never exists — every session warned. Entries are now resolved
the way pi installs them (`npm:` → `npm/node_modules/<name>`, `git:` → `git/<host>/<path>`). Found on
the same clean VM install, whose only ACP entry is an `npm:` spec.

## [0.5.1] - 2026-12-01

**Fix — `/skill-latch` as the first thing in a fresh session said “no skills loaded”.** The command
runs before the first `before_agent_start`, so the skill list captured by that hook was still empty,
and the prompt fell back to “nothing is loaded — say so first”. It now asks the host at command time
(`ctx.getSystemPromptOptions()`), which is populated as soon as the session exists. Found on a clean
Windows VM install, where typing `/skill-latch` right after `pi install` is exactly what a new user
does.

## [Unreleased]

### Added

- `/skill-latch` — one command, no arguments. It hands the trigger-table setup to the model: read the
  config and the README section, ask how the user refers to each skill, write the entries, tell the
  user to `/reload`. The judgements (“we call it 跑仿真”) do not fit a flag parser, so there is none.
  Nothing runs while the table is configured — no tool, no injection, no standing rule.
- Startup check, once per session: the word list matching no installed skill, and a missing or broken
  `billion-context` install (without ACP nothing folds, so boundary notes are idle). Both messages
  point at `/skill-latch`.

### Changed

- Version 0.5.0.

## [0.4.1] - 2026-11-29

**Reverted: the 0.4.0 provider-layer nudge filter.** Its premise was wrong. `billion-context` 0.1.216+
does not append its reminders from a Pi hook — it patches `globalThis.fetch` in-process
(`installFetchChain`) and rewrites the outgoing request there, which happens **after** every
`before_provider_request` handler has already returned. `acp/provider-nudge.ts` therefore never saw a
reminder; the filter was dead on arrival and has been deleted along with its tests. Verified live: a
gentle reminder arrived unchanged with the filter installed.

What actually works lives upstream: `compress.nudgeGrowthTokens` (default `50000`) sets the growth
cadence, `compress.maxContextLimit` the pressure band, and `compress.injectNudge: false` turns reminders
off entirely — the emergency truncation path stays armed either way. The per-turn boundary line in this
package never depended on the reminder.

Also reverted: the entry-gate tests go back to asserting that a gated copy registers no hooks at all,
and `acp/nudge-filter.ts` keeps its original predicates (the extracted text matchers were only used by
the deleted module).

## [0.4.0] - 2026-11-28

**New — the routine ACP nudge is now dropped at the provider layer.** `billion-context` 0.1.216+
appends its "you should compress" reminder in the local proxy, after every Pi hook has run, so the
message-level filter (`acp/nudge-filter.ts`) never saw it: the gentle reminder came back on every turn
from `minContextLimitPct` (45%) onward. The new `acp/provider-nudge.ts` inspects the outgoing provider
payload (`messages` for Anthropic/OpenAI, `input` for Responses, `contents` for Gemini) and removes the
trailing *routine* reminder only; emergency (`Context limit reached`, `[EMERGENCY`) and tier (`[TIER `)
reminders stay, and text the user actually typed is never dropped. The handler is registered *before*
the entry gate on purpose — this is the one job the inactive copy still performs when a local variant
runs the skill features.

The filter only sees the reminder if this package loads **after** `billion-context` in `packages`
(`before_provider_request` handlers run in registration order); `tests/skill-latch-provider-nudge.test.mjs`
asserts that order against `profiles/local/settings.json`.

## [0.3.0] - 2026-11-28

**Behavior change — the boundary note is now every turn.** While a skill is latched, the note is
emitted on every request, not only on turns that already carry an ACP nudge. The wording is a rule
(`endId must not exceed …`) rather than a hint; multiple skills share one line, sorted by boundary,
with `To keep all` naming the smallest limit. It still never blocks compression, and if a body does
fold the next turn reports it once with the full path to re-read. A folded skill is removed from the
same turn's boundary line before that line is built, so the two notices cannot contradict each other.
This makes the note work when the model compresses on its own, and under `billion-context` 0.1.216+,
whose nudges are injected at the local proxy after every Pi hook.

- Adapted to the upstream rename `billion-context-pi` → `billion-context`; the anchor test now finds
  `dist/agent/pi-native.js`. The old nudge filter remains only as a compatibility path for ACP
  versions that still append reminders in `context`.
- `peerDependencies` relaxed: `@earendil-works/pi-coding-agent >=1.6.0` → `>=1.5.0`. 1.5.0 already has
  the actionable `turn_end` boundary with `outcome` (`"completed" | "aborted" | "error"`), and the
  extension only uses the 1.5.0+ event surface.
- README ACP section and `settings.hints` documentation updated; `settings.hints = false` disables
  the keyword hint but leaves compression boundary notes running.

## [0.2.0]

Requires `pi` 1.6.0 or newer. The hint now expires at the end of a *turn* rather than at the end of a
user message, which becomes observable through `turn_end`'s `outcome`.

- **The skill hint now lives for one turn, not one user message.** A turn is one LLM request plus the
  tool calls it makes; by its end the model has either read the named `SKILL.md` or moved on. The old
  boundary was `agent_settled`, which fires only after the whole message settles — so a message with N
  requests re-read the same hint N times, a cost paid per request, which is exactly what this package
  exists to avoid. `turn_end` also carries `outcome`, so a failed turn (rate limit, abort) leaves the
  slate alone and the retry still sees the names.
- **Carry-over is now at most two hints per user message:** the full hint in the first turn, one
  `Previously named, final reminder:` line in the second, then silence. Reading the skill at any point
  drops it from the carried list.
- `peerDependencies` now requires `@earendil-works/pi-coding-agent >=1.6.0` instead of `*`.
- README now leads with install: prerequisites, the one-line `pi install git:…`, a variants table,
  and an **"If you are an agent reading this"** block, so an agent can install without guessing.
- `fresh-check --source <spec>` verifies an already-published source (`git:…`, `npm:…`, a path)
  instead of packing the working tree; run it with `--auth` for the real-turn check too.

## [0.1.0]

First public version. Extracted from a local Pi extension and generalised for sharing:

- `<skill-hint>`: keyword hits in the user's own words name the matching skills, with paths.
- `search_skills`: keyword search over names, descriptions and your trigger words; no query lists
  all skills.
- The native `<available_skills>` list is cleared from the system prompt unless
  `settings.nativeSkillList` keeps it. A first-request self-check reports when another package
  snapshotted the prompt before the list was cleared.
- Word list, `presets`, `companion` edges and `noname` all live in one user-owned config at
  `<agentDir>/skill-latch.json`; the package ships an empty example instead of a personal list.
- ACP integration is now optional and detected from the transcript: compression boundary notes,
  folded-body notices and daily-nudge filtering only activate when ACP's message refs appear. The
  package degrades to the on-demand skill channels on stock Pi.
- `settings.entry` arbitrates between this package and a local variant installed on the same machine:
  explicit `"local"` / `"generic"`, or `"auto"` where the copy loaded first wins. Both can stay
  registered; only one wires up, so neither double-registers `search_skills` nor double-injects hints.
- `npm run pack-check` verifies the *packed* artifact: pack, install into an empty project, load that
  copy through pi's jiti loader, assert hooks, tool, hint and query. Catches what a dev tree hides
  (missing `files` entries, `node_modules/` type-stripping limits, a peer dependency that never
  resolves).
- `npm run fresh-check` builds a throwaway agent dir whose only package is this one, so Pi's own
  discovery has to find it; with `--auth <file>` it also runs one real turn and asserts
  `search_skills` answers. Credentials are copied, never read.
- `bin/audit-triggers.ts` reports skills no hint can reach, orphaned trigger keys, dead companion
  edges and unused presets. Defaults follow Pi's standard skill locations instead of a local
  checkout layout.
