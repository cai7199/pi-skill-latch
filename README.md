# pi-skill-latch

**Make skills cost nothing until they are needed.**

Pi advertises every installed skill on every request — name, description, path — and most turns use
none of them. This package hides that standing list and replaces it with two channels that only pay
when they hit:

- **`<skill-hint>`** — the user's words matched against a trigger list you write; a hit names the
  skill and its path. One line, only on matching turns.
- **`search_skills`** — a tool the model calls before a specialized task or an improvised workflow; a hint is a shortcut, not a prerequisite. One call, only when called.

With [`billion-context`](https://www.npmjs.com/package/billion-context) (ACP) or `context-manager`
installed it adds compression boundary notes, so a skill body you just read is not folded out from
under you.

## Install

Requires `pi` 1.5.0+ (built and tested against 1.7.0) and reachable `git` + npm registry — `pi
install` clones the repo and runs `npm install --omit=dev` inside it.

```bash
pi install git:github.com/cai7199/pi-skill-latch
```

Restart pi afterwards; extensions are not hot-reloaded. `pi list` should show
`git:github.com/cai7199/pi-skill-latch` resolved under `<agentDir>\git\github.com\cai7199\`.

| | |
|---|---|
| Pin a version | `pi install git:github.com/cai7199/pi-skill-latch#v0.5.4` |
| Try for one run | `pi install -e git:github.com/cai7199/pi-skill-latch` |
| From a checkout | `pi install ./path/to/pi-skill-latch` |
| Uninstall | `pi remove git:github.com/cai7199/pi-skill-latch` |

## Quick start

1. Install, restart pi.
2. Run `/skill-latch`. The model reads the config format and the installed skills, asks how you
   actually refer to them (“跑个仿真”, not “simulation”), writes the entries, and tells you to reload.
3. `/reload`.

No config file? The hints stay quiet and `search_skills` still works. The command is the only
surface — nothing runs while the table is configured, so the model stays unaware of this extension
until you ask.

**For an agent installing this:** install → ask the user to restart → run `/skill-latch` → verify
with `pi list`. Do not invent trigger words and do not edit `<agentDir>\settings.json`; the installer
already wrote it.

## Configuration

Read once at startup from `<agentDir>\skill-latch.json` (`agentDir` is `PI_CODING_AGENT_DIR`, or
`~\.pi\agent`), or from `skill-latch.json` at the root of any package you load **by path** in
`settings.json` (hosted packages are rewritten on upgrade, so a config inside them would not survive).
`SKILL_LATCH_CONFIG` overrides the path; the older `SKILL_LATCH_SUGGEST_CONFIG` still works.

```bash
copy skill-suggest.example.json "%USERPROFILE%\.pi\agent\skill-latch.json"   # Windows
cp skill-suggest.example.json ~/.pi/agent/skill-latch.json                   # macOS / Linux
```

The file is a **word list**: skill name → trigger words. Four reserved keys carry everything else,
and their values are objects, so they never collide with a skill name.

```json
{
  "settings": {
    "acp": "auto",
    "nativeSkillList": false,
    "searchTool": true,
    "hints": true,
    "debug": false
  },
  "presets": {
    "doc-work": ["paper", "manuscript", "write a report"]
  },
  "spectre": ["simulation", "spice", "corner sweep"],
  "office-docx": ["docx", "word doc", "three-line table"],
  "companion": {
    "writing": { "office-docx": ["@doc-work"] }
  },
  "noname": { "writing": true }
}
```

| Key | Meaning |
|---|---|
| `<skill-name>` | Trigger words for that skill. ASCII words match on word boundaries; a trailing `*` widens the right edge (`guideline*`); `[]` mutes the skill. |
| `presets` | Named word fragments, referenced as `"@name"` from a word list or a companion condition. Expanded once, one level deep. |
| `companion` | Skills to name alongside a matched skill. Array form is unconditional; object form (`{ "office-docx": ["@doc-work"] }`) only fires when one of those words matched this turn. |
| `noname` | Skills whose own name must not act as a trigger (`writing`, `review` — names that are also ordinary words). |
| `settings.acp` | `"auto"` (default) turns compression notes on once ACP or `context-manager` message refs appear in the transcript; `true` / `false` force it. |
| `settings.nativeSkillList` | `true` keeps Pi's native `<available_skills>` list — the escape hatch. |
| `settings.searchTool` | `false` skips registering `search_skills`. |
| `settings.hints` | `false` disables `<skill-hint>` injection and its standing rule; ACP notes still run. |
| `settings.debug` | `true` writes `<agentDir>\skill-latch-debug.log` every turn. |
| `settings.entry` | `"auto"` (default) lets the copy that loads first win; `"local"` / `"generic"` name the winner — only relevant when a machine-local variant is installed too. |

Environment overrides beat the file: `SKILL_LATCH_NATIVE_SKILL_LIST=1`, `SKILL_LATCH_DEBUG=1`,
`SKILL_LATCH_CONFIG=<path>`.

**Why a hand-written list instead of the descriptions?** Descriptions are written for the model, not
for matching: long, mostly English while the user may type Chinese, and repeated across skills. Only
a written list knows that “跑个仿真” means `spectre`. Skills without an entry stay reachable by name
(≥ 5 characters, not in `noname`) and through `search_skills`.

## Commands

```bash
/skill-latch                      # hand configuration to the model (one command, no arguments)
node bin/audit-triggers.ts        # scan <agentDir>\skills, .pi\skills, .agents\skills
node bin/audit-triggers.ts --root <dir>... --config <path> --strict
```

The audit exits 1 on `ERROR` (a skill has no effective trigger at all) or on `WARN` with `--strict`
(only its bare name matches). It also reports keys matching no installed skill, companion edges that
can never fire, and unused or broken `@presets` — all silently dropped at runtime.

## How it works

`before_agent_start` clears the native skill list, then injects whatever matched this turn. A hint is
a **candidate, not an instruction** — keyword matching is lexical, and a standing rule states this explicitly. Hints
and carried reminders last one turn each; `disable-model-invocation` skills are never hinted.

**Load order matters.** If another package returns `systemPrompt` from `before_agent_start`, it
snapshots the prompt with the native list still in it, and clearing afterwards is too late. List this
package before it:

```json
{ "packages": ["git:github.com/cai7199/pi-skill-latch", "npm:billion-context"] }
```

If that still goes wrong, the first request logs a warning naming the problem instead of failing
silently. Two copies of this idea (a machine-local variant plus this package) cannot both wire up:
exactly one takes the wheel per `settings.entry`, the other registers nothing and logs one line.

## Compression boundary notes (optional)

Everything above runs on stock Pi. With `billion-context` **0.1.216+** or `context-manager`, the
package also tracks which skill bodies were read and reports the last message they safely fit under —
every turn, for as long as the skill is latched:

```text
SKILL LATCH — if still needed, endId must not exceed these limits: spectre m00142, paper m00199.
To keep all: m00142. Past a limit the body folds to a summary (you'll be told). Ceiling, not target.
```

It is a rule, not a gate: compression is never blocked, and a folded body is reported once with the
full path to re-read it. The line is recomputed from the transcript every turn, so it holds even when
the model compresses outside an ACP nudge. ACP's suffix numeric refs (`m00100`) and
`context-manager`'s prefix refs (`<acp …>m<entryId></acp>`) are both detected from the transcript —
no refs, no registrations, nothing idle. For `context-manager`, the safe ceiling is the last token
before the assistant `read` tool-call group (falling back to a visible summary block id such as
`b1`), never the read result's own ref.

Reminders from `billion-context-pi` 0.1.83 were appended inside Pi's `context` hook and are filtered
here; from 0.1.216 they are injected after every hook returns, so tune them where they are produced
instead — `compress.nudgeGrowthTokens` (default `50000`), `compress.maxContextLimit`,
`compress.injectNudge: false` (the emergency truncation net stays armed).

## Startup warning

Reported once per session, and only when something is wrong:

```text
Warning: skill-latch: 1 个技能还没有触发词（prompt-schema-contract），请执行/skill-latch
Warning: skill-latch: 2 个技能还没有触发词（a、b）；触发词表与已装技能对不上，请执行/skill-latch
Warning: skill-latch: settings.json 里的 billion-context 条目指向的目录不存在；请修正或移除该条目
```

(`Warning: ` is the prefix Pi adds for that level — the extension text starts at `skill-latch:`.)
Reported causes:

- a skill has no trigger words yet (only the name fallback, or nothing at all);
- the word list matches no installed skill — with the native list hidden, a mismatched table means
  hints never fire;
- `billion-context` is listed in `settings.json` but its directory is gone — fix or remove that
  entry.

**Not having `billion-context` installed is not a problem.** ACP is an optional enhancement: without
it the package falls back to the on-demand skill channel, and another context manager such as
`context-manager` works too.
So a `packages` list with no BCP entry produces no warning; only a listed-but-missing directory does.

## Development

`npm test` runs the suite (node --test, type stripping). Bundle layout, ACP anchor pinning and the
live-turn check are in [CONTRIBUTING.md](CONTRIBUTING.md); maintainer checks (`npm run pack-check`,
`npm run fresh-check`) prove the *packed artifact*, not the dev tree.

## Requirements

- Pi 1.5.0+ with the `context_with_system` hook; the floor is that hook plus `turn_end`'s `outcome`,
  because a failed turn must not wipe the hint before the retry sees it.
- No runtime dependencies beyond what Pi provides (`typebox` is a peer dependency). Node ≥ 22.18 is
  only needed to run the bundled tests and CLI directly.

## License

MIT.
