# Maintaining pi-skill-latch

## Checks that prove the artifact

```bash
npm run pack-check      # packed tarball installs and loads through pi's own loader (no credentials)
npm run fresh-check     # empty agent dir: pi discovers it, the word list fires (no credentials)
npm run fresh-check -- --auth <path/to/auth.json>   # plus one real turn calling search_skills
npm run fresh-check -- --source git:github.com/cai7199/pi-skill-latch   # skip packing, pull what is published
```

`--source` swaps the tarball for a published spec (`git:…`, `npm:…`, a path), so the same check runs
against what users actually install — still in a throwaway agent dir, still cleaned up afterwards.

`pack-check` packs the tarball, installs it into an empty project, and loads **that copy** through
pi's own jiti loader — asserting the hooks wired, `search_skills` registered, `<skill-hint>` injected
and the tool answering. A working dev tree proves nothing about a published artifact: files move
into `node_modules/` (where Node's native type stripping refuses
`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), only `files`-whitelisted paths survive, and
`typebox` arrives through `peerDependencies`.

`fresh-check` goes one level up: it builds a throwaway agent dir whose only package is this one, so
Pi's own discovery has to find it, then (with `--auth`) runs a single real turn against a model to
prove `search_skills` answers. The credential file is only copied into the temp dir — never parsed,
never printed.

## Tests

```bash
npm test                                   # node --test, type stripping
PI_ACP_BUNDLE=<path>/billion-context/dist/agent/pi-native.js npm test   # also verify ACP anchors
```

`test/acp-anchors.test.ts` pins the text anchors that `src/acp/nudge-filter.ts` uses to recognise ACP
reminders. ACP does not tag them, so a wording change upstream would make the filter fail silently;
that test is the alarm. The new `billion-context` bundle is found under
`node_modules/billion-context/dist/agent/pi-native.js`; its proxy-level reminders are matched only as
plain text, and only when they are still visible to a Pi hook (0.1.83 layout).

## What not to break

See [AGENTS.md](AGENTS.md) — the load-order rule and the two-place mirror are the ones that fail
silently.
