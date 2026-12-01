# pi-skill-latch

Pi package that makes skills cost nothing until they are needed: keyword hints plus a
`search_skills` tool instead of advertising every skill on every request.

## Install

Needs a working `pi` **1.5.0 or newer** (Node >= 22.18; built and tested against 1.7.0). `pi install` clones the repo and runs
`npm install --omit=dev` inside it, so `git` and the npm registry must be reachable.

```bash
pi install git:github.com/cai7199/pi-skill-latch
```

Restart pi afterwards — extensions are not hot-reloaded. `pi list` should then show
`git:github.com/cai7199/pi-skill-latch` resolved to a directory under
`<agentDir>\git\github.com\cai7199\`.

| | |
|---|---|
| pin a version | `pi install git:github.com/cai7199/pi-skill-latch#v0.4.0` |
| try for one run | `pi install -e git:github.com/cai7199/pi-skill-latch` |
| from a checkout | `pi install ./path/to/pi-skill-latch` |
| uninstall | `pi remove git:github.com/cai7199/pi-skill-latch` |

Optional, but this is what makes the keyword hints fire: copy `skill-suggest.example.json` to
`<agentDir>\skill-latch.json` and put your own words there (`agentDir` is `PI_CODING_AGENT_DIR`, or
`~\.pi\agent`). Without it `<skill-hint>` stays quiet and `search_skills` still works.

### If you are an agent reading this

1. Run `pi install git:github.com/cai7199/pi-skill-latch`.
2. Ask the user to restart pi; the extension does not hot-reload.
3. Verify with `pi list` — the entry must resolve to a directory under `<agentDir>\git\github.com\cai7199\`.
4. Leave `<agentDir>\settings.json` alone; `pi install` already wrote it. Ask the user for their own
   trigger words instead of inventing keywords.

## Compatibility

`peerDependencies` requires `pi >=1.5.0`; built and tested against 1.7.0. The floor is the
`context_with_system` hook plus `turn_end`'s `outcome` — a failed turn (rate limit, abort) must not
wipe the hint before the retry sees it.

ACP extras (compression boundary notes, folded-body notices, nudge filtering) stay optional and
self-detecting: on stock Pi the package degrades to the keyword hint and `search_skills`.

## How it works

Pi advertises every installed skill in the system prompt — name, description and path, for every
skill, on every request. Most turns use none of them. This package removes that standing list and
replaces it with two channels that only pay when they hit:

- **`<skill-hint>`** — the user's own words are matched against a word list you write, and hits are
  named in the request with their path. Costs one line, only on the turns that match.
- **`search_skills`** — when nothing matched, the model can search skills by keyword (name,
  description, your trigger words). Costs one tool call, only when called.

With [ACP](#acp-optional-compression-boundary-notes) (`billion-context`) installed it also does
one more thing: it reports where compression may cut **without folding the skill body you just
read**, and tells the model when a body has already been folded into a summary.

## Verify an install

Maintainer checks — `npm run pack-check`, `npm run fresh-check` — live in
[CONTRIBUTING.md](CONTRIBUTING.md). They prove the *packed artifact*, not the dev tree.

## Configure

Read once at startup from `<agentDir>\skill-latch.json` — `agentDir` is `PI_CODING_AGENT_DIR`, or
`~\.pi\agent` when unset. Override the path with `SKILL_LATCH_CONFIG` (the older
`SKILL_LATCH_SUGGEST_CONFIG` still works).

```bash
# Windows
copy skill-suggest.example.json "<agentDir>\skill-latch.json"
# macOS / Linux
cp skill-suggest.example.json "<agentDir>/skill-latch.json"
```

### Let the agent write it

`/skill-latch` hands the job to the model: it reads the config file and this section, asks how you
actually refer to each skill (“跑个仿真”, not “simulation”), then writes the entries and tells you to
`/reload`. It is **one** command with no arguments — the choices involved are judgements, not flags.

Nothing runs while the table is configured: the command is the only surface, so the model stays
unaware of this extension until you ask.

Configuration stays out of the package: the file lives in `<agentDir>`, never in the repo, so
`pi update --extensions` cannot overwrite it and a fresh install starts from the example rather than
from someone else's word list.

Two things get reported at startup, once per session, and only when something is wrong. They share a
single line, because they call for the same action:

```text
Warning: 存在触发词表与skill错位或BCP占位问题，请执行/skill-latch
```

(`Warning: ` is the prefix Pi adds for the warning level — the extension text starts at
`存在`, so the line carries one prefix, not two.)

- the word list matches no installed skill (the native `<available_skills>` list is hidden, so a
  mismatched table means hints never fire);
- `billion-context` (ACP) is missing, or listed in `settings.json` with its directory gone. Without
  ACP nothing folds, so the boundary notes are idle — ignore that half if you only want on-demand
  loading.

The root of the file is a **word list**: skill name → trigger words. Four reserved keys carry the
rest (`settings`, `presets`, `companion`, `noname`); their values are objects, so they never collide
with a skill name.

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
| `settings.entry` | `"auto"` (default) lets the copy that loads first take the wheel; `"local"` / `"generic"` name the winner explicitly. Only matters when a local variant is installed alongside this package — see [coexistence](#coexisting-with-a-local-variant). |
| `settings.acp` | `"auto"` (default) enables the compression boundary notes only after ACP message refs show up in the transcript; `true` forces them on; `false` turns them off entirely. |
| `settings.nativeSkillList` | `true` keeps Pi's native `<available_skills>` list. Escape hatch when a skill stops being used. |
| `settings.searchTool` | `false` skips registering `search_skills`. |
| `settings.hints` | `false` disables `<skill-hint>` injection (and its one standing rule). Compression boundary notes still run. |
| `settings.debug` | `true` writes `<agentDir>\skill-latch-debug.log` every turn: message index, ref, tool call id, text head. |
| `<skill-name>` | Trigger words for that skill. ASCII words match on word boundaries; a trailing `*` widens the right edge (`guideline*`). `[]` mutes the skill. |
| `presets` | Named word fragments; reference them as `"@name"` from a word list or a companion condition. Expanded once, one level deep. |
| `companion` | Skill → companion skills to name together when the source is named. Array form is unconditional; object form (`{ "office-docx": ["@doc-work"] }`) only fires when one of those words matched this turn. |
| `noname` | Skills whose own name must not act as a trigger word (`writing`, `review` — names that are also ordinary words). |

Environment overrides win over the file: `SKILL_LATCH_NATIVE_SKILL_LIST=1`, `SKILL_LATCH_DEBUG=1`,
`SKILL_LATCH_CONFIG=<path>`.

### Why a word list and not the description

A description is written for the model, not for matching: long, often English while the user types
Chinese, and repeated across skills. A hand-written list is the only place that knows "跑个仿真"
means `spectre`. Skills without an entry still work through their name (≥ 5 chars, not in `noname`)
and through `search_skills`.

### Check what is reachable

```bash
node bin/audit-triggers.ts            # scans <agentDir>\skills, .pi\skills, .agents\skills
node bin/audit-triggers.ts --root <dir>... --config <path> --strict
```

Exit code 1 on `ERROR` (a skill has no effective trigger at all — only reachable through
`search_skills`), or on `WARN` with `--strict` (only the bare name matches). It also reports trigger
keys that match no installed skill, companion edges that can never fire, and unused or broken
`@preset`s — all of which are silently dropped at runtime.

## ACP: optional compression boundary notes

Everything above works on stock Pi. If [ACP](https://www.npmjs.com/package/billion-context)
**0.1.216+** is loaded, this package also watches which skill bodies were read and reports the last
message they safely fit under. While a skill is latched, the line is emitted **every turn**:

```text
SKILL LATCH — paper (if still needed): endId must not exceed m00142. Past it the body folds to a
summary (you'll be told). Ceiling, not target.
```

Multiple skills share one line, sorted by boundary; `To keep all` gives the smallest number:

```text
SKILL LATCH — if still needed, endId must not exceed these limits: spectre m00142, paper m00199.
To keep all: m00142. Past a limit the body folds to a summary (you'll be told). Ceiling, not target.
```

The wording is a rule, not an execution gate: compression is never blocked. If a body does get
folded, the next turn says so once, with the full path to re-read. The line is computed from the
current transcript every turn, so it still applies when the model compresses outside an ACP nudge;
it does not depend on ACP's own reminder at all.

ACP is detected from the transcript itself — once a message carries an `<acp …>mNNNNN</acp>` ref,
the notes turn on; with `settings.acp = "auto"` and no ACP, the whole subsystem stays idle instead of
accumulating registrations it can never report.

**Old ACP compatibility.** `billion-context-pi` 0.1.83 appended its reminders inside Pi's `context`
hook, where this package still filters the routine one. From `billion-context` **0.1.216** the
reminders are injected after every Pi hook returns, so no filter can see them — tune them upstream
(next paragraph). The per-turn boundary line is what makes compression safe either way.

If the reminders feel like wallpaper under 0.1.216+, tune them where they are actually produced
instead of intercepting them: `compress.nudgeGrowthTokens` (default `50000`; raise it to halve the
cadence), `compress.maxContextLimit` (pressure band) and `compress.injectNudge: false` (off entirely,
the emergency truncation safety net stays armed).

**Load order matters.** If another package returns `systemPrompt` from `before_agent_start`, it
snapshots the prompt with the native skill list still in it, and clearing afterwards is too late.
List this package before that one in settings:

```json
{
  "packages": [
    "npm:pi-skill-latch",
    "npm:billion-context"
  ]
}
```

If that did not work, the first request logs a warning naming the problem instead of failing
silently.

## Coexisting with a local variant

A machine can carry two implementations of the same idea: a local, machine-specific variant (its own
word list, its own hardening) and this package. They cannot both wire up — both would register
`search_skills`, inject `<skill-hint>`, and clear the native skill list.

So both load, and exactly one takes the wheel. The winner is decided at startup:

1. `settings.entry` names it (`"local"` or `"generic"`) — this beats load order;
2. with `"auto"`, whichever copy is loaded first claims the slot. **`packages` order is therefore
   precedence**, so listing the local variant first keeps it the default.

The other copy registers nothing and logs one line. Nothing is shared between them: the decision
lives in the same config file (`settings.entry`), and each copy carries a mirror of the rule.

```json
{
  "packages": ["./my-local-variant", "npm:pi-skill-latch", "npm:billion-context"]
}
```

```json
{ "settings": { "entry": "local" } }
```

## Trade-offs, stated plainly
- The model no longer knows which skills exist. It has to be pointed at them, or ask. That is the
  whole saving; the hint lead and the `search_skills` description both carry it.
- A matched hint is a **candidate**, not an instruction. A standing rule says so, because keyword
  matching is lexical and will hand the model a skill the task does not need.
- Hints and carried reminders last one turn each. Repeating them every turn is how a useful nudge
  becomes wallpaper.
- `disable-model-invocation` skills are never hinted (the model cannot see them either).

## Requirements

- Pi with the `context_with_system` extension hook (1.5.x and later).
- No runtime dependencies beyond what Pi provides (`typebox` is a peer dependency, resolved by the
  host). Node ≥ 22.18 is only needed to run the bundled tests and CLI directly.

## Development

`npm test` runs the suite (node --test, type stripping). How the ACP anchors are pinned, which bundle
layout they assume, and the live-turn check are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT.
