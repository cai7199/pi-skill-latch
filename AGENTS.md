# Maintaining skill-latch

Four rules that fail **silently** when broken. Everything else is in `src/index.ts`'s header.

- **Load order.** In `packages`, this one must come before any package that returns `systemPrompt`
  from `before_agent_start` (e.g. `billion-context`). Reversed, nothing errors — the native
  `<available_skills>` list just quietly comes back. The first request logs a warning when it does.
- **Entry gate first.** `claimEntry` must run before any `await` in the entry point. The slot lives on
  `globalThis` under a `Symbol.for` key and is not released by `/reload`, so a late claim loses to a
  stale one. `src/entry-gate.ts` is a mirror of the local variant's copy: change a predicate, change
  both.
- **Synthesise user messages.** Anything injected into the transcript goes in as a user message.
  Putting it in `system` replays the whole prompt prefix and invalidates the cache.
- **Hook choice.** Boundary notes and the hint filter hang on `context_with_system`, never `context`:
  ACP 0.1.216+ injects its reminders below the hooks, so a `context`-based filter idles without
  erroring.
- **Compression refs.** Boundary notes support legacy ACP's trailing numeric refs and
  `context-manager`'s leading `<acp …>m<entryId></acp>` refs (plus its summary block ids `bN` as a
  fallback ceiling). For `context-manager` never use the read result's own ref as the boundary —
  find the assistant `read` tool-call group and take the nearest safe token before it. Presence
  detects both shapes; keep this package and the machine-local variant in sync.

Config lives in `<agentDir>`, is read once at startup, and never ships inside the package — a git
install is hard-reset by `pi update --extensions`, so a config committed here would vanish. Tests:
`npm test`; after touching ACP anchor constants, `PI_ACP_BUNDLE=… npm test` first (see
[CONTRIBUTING.md](CONTRIBUTING.md)).
