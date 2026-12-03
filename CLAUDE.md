# VeroTorno - working notes

Context for continuing work on this repository. The current version is whatever
`plugins/vero-torno/.claude-plugin/plugin.json` says; no other file states one. The
plugin's name is always written **VeroTorno** (display) or `vero-torno` (key); the slogan
is *Find. Click. Go.*

## Working rules

- **A question gets an answer, nothing else.** When the owner asks for information -
  "how does X work", "what about Y", "why is Z" - reply with the information and change
  no files. Do not edit, stage, create or delete anything as a side effect of answering.
- **Ask before changing anything that was not asked for.** If you spot something worth
  changing - wrong documentation, a bug, a stale reference, an obvious improvement - say
  what it is and why it should change, then wait for a yes. Noticing a problem while
  doing something else is a reason to report it, not a licence to fix it. Approval for
  one change never extends to the next thing you notice.
- **Never commit.** Do not run `git commit`, `git push`, `git tag`, `git rebase` or
  anything else that writes history - not even when the work is finished, the tree is
  clean and the change is obviously correct. Editing files and staging them is fine;
  creating a commit is the repo owner's call, always.
- **Finish with a really short commit description.** When an implementation is done, hand
  back a one-line commit message for the owner to use. One line, no body, no explanation
  wrapped around it.
- **Documentation describes the plugin as it is, not its history.** No "was decided",
  "replaced", "earlier design" or similar in any published file; a section that moves a
  user from an older release is the one exception.

## What this is

A Claude Code plugin - a **mod**: one TypeScript hooks module - that Lists your prompts in this session with the start of each answer, so one click takes you back to any of them.

`~~` typed into the empty prompt box (or `/vero-torno`) opens a pane listing the person's
prompts in the open conversation, newest first, each with the first sentence Claude showed
after it;
**Go** scrolls the chat to that prompt, **Latest** to the end, and a filter box narrows the
list. It reads the conversation and nothing else: it never changes a prompt, never sends
one, and writes no file.

Repository `GomelHawk/VeroTorno`, plugin `vero-torno`, display name `VeroTorno`, command
`/vero-torno`, MIT. English only, by the owner's decision. Installed only from
[VeroPlugins](https://github.com/GomelHawk/VeroPlugins) (marketplace `vero-plugins`), the
one catalog for every Vero plugin; that repository's CLAUDE.md has the catalog rules and
the canonical source check, and its STANDARD.md the rules every Vero plugin follows.

## Repository layout

```
VeroTorno/                                      the plugin's repository (the catalog is VeroPlugins)
├── .gitattributes                          * text=auto eol=lf
├── .github/workflows/ci.yml                manifests + plugin test, shell lint, smoke, endings
├── .github/workflows/release.yml           a v* tag tells VeroPlugins' CI to re-check the entry
├── .github/dependabot.yml                  watches the CI actions; there are no deps
├── assets/                                 logo.png (1024×1024), horizontal-logo.png (1024×368)
├── tests/smoke.sh                          repo invariants: bash + grep + python3
├── install.sh / uninstall.sh               (--scope project|local DIR for a project)
├── CLAUDE.md                               this file
├── CONTRIBUTING.md                         testing, CI, publishing: for maintainers
├── README.md                               user-facing docs; byte-identical copy in the plugin
└── plugins/vero-torno/                         the plugin, name "vero-torno"
    ├── .claude-plugin/plugin.json          manifest: version, userConfig, "types" contract
    ├── hooks/hooks.json                    { "modules": ["./register.tsx"] }, nothing else
    ├── hooks/register.tsx                  the mod: the source check, /vero-torno, the band, your hooks
    ├── hooks/history.ts                    the pure rules: trigger, prompts, answers, Go targets, filter
    ├── hooks/source-check.ts               the shared source check: a byte-identical copy of VeroPlugins/shared/hooks/
    ├── types/index.d.ts                    $.state contract: PluginState['vero-torno']
    ├── tests/stopped.test.tsx              `claude plugin test`: stopped mode on both surfaces
    ├── tests/history.test.ts               the pure rules, as tables
    ├── tests/pane.test.tsx                 the trigger, the pane, the filter, on both surfaces
    └── tests/source-check.test.ts          the source check's table: a copy of VeroPlugins/shared/tests/
```

## How it works

**The trigger.** A `prompt.edit` hook: when the edit types the last character of the
`trigger` option (default `~~`) into a box holding exactly the rest of it, `trigger()`
answers an empty box, and the pane opens 50 ms later (`$.clock.sleep`), once the editor
has drawn that answer: the engine gives a pane the keys only over an empty prompt box.
The whole trigger in one edit stays text: `prompt.edit` has no `key` for a paste and for
a burst of keys alike, so a fast `~~` cannot be told from a pasted one.
With anything else in the box the edit is left to the editor, so `~~strike~~` and a `~~~`
fence type as usual inside a draft; there `/vero-torno` opens the same pane.
`triggerOf()` accepts two to four punctuation characters holding none of `@@`
(VeroInserto), `##` (VeroToDo), `//` and `--`; anything else is `~~`.

**The list.** The `Pane` render hook reads `$.session.messages({ last: 1 })` on every draw
and works the list out again only when `turns`, the prompts sent or that newest row's
`uuid` changed since (`listed`, a module cache), so a filter keystroke only filters. The
cache keeps of each prompt its drawn line, its `keyOf()` and what the filter looks in
(`hayOf()`: the first `LOOKED_AT` characters and the answer, lower case), never the
whole prompt. Working it out reads `$.session.messages({ as: 'api', last: 4096 })`. The
API form is needed: it carries a prompt typed mid-turn (framed as
"The user sent a new message while you were working:", which `textOf()` unwraps with two
plain searches and marks `isMidTurn`) and
Claude's progress notes (thinking blocks with text), which the plain rows leave out.
`promptsOf()` walks the user blocks: a prompt is one the person sent (`pane.typed`, the
last 1000 prompts seen at `prompt.submit` whose origin is the composer or Remote Control
(`bridge`), each as `keyOf()`: its first 100 characters with white space folded, only the
first 400 looked at), however it opens; before the first
such prompt (sent before the plugin loaded) a user text is a prompt unless it opens like
a text Claude Code writes (`ENGINE_TEXT`: reminders, images, skills, hook feedback,
another session's message; `COMPACTED`: the summary a compaction leaves, so after one the
list starts there). The answer is the first text or progress note Claude shows after the
prompt; a notification in between ends that prompt's turn. A `turn.complete` of the main loop bumps `pane.turns`, which redraws the
list. `pane.typed` takes what `next(e)` says entered, so a prompt a hook beneath rewrote
is known by the text its row holds. Every drawn string goes through `cleaned()`: escape
sequences out, every control and format character but the zero-width joiner (it holds a
joined emoji together) a space, cut to length; one such character in a `Text` makes the
engine refuse the whole tree. The hook's `.catch` draws one dim line when the list cannot
be read.

**The desktop app.** Claude Code Desktop refuses a transcript scroll from a plugin
(`transcript not scrollable here`, seen 2026-12-03). On the `desktop` surface the pane
draws no Go and no Latest, `APP_NOTE` in their place, and a Copy button on each row:
`$.ui.copy()` of `copyText()` - the prompt cleaned, on one line, its first 2,000
characters (the row shows its first 200) - with a toast either way. Enter in the filter does nothing there.

**Go.** `$.ui.scroll({ to: { requestId } })` (`goTo()`), answering the person's press -
the press handler returns the scroll's promise, so the engine waits for it, where a
`pressed()` fire-and-forget returns first and a strict surface may no longer count the
scroll as the person's own; a refusal toasts the engine's reason (`GO_TOAST.cannotScroll`,
one line, 80 characters): a
transcript row moves only then. The target is a stored row's `uuid`: rows carry it only
on a read naming `last` or `after`, and it is the id the row's `UserMessage` drawing
sees. `targetsOf()` matches prompts to user rows in order from the newest end, where the
API list and the stored rows both end (the API list may start earlier: an assistant
message with tool calls is several stored rows). Each prompt takes the nearest row whose
folded text is the prompt or starts with it, below the row the newer prompt took, and
above the nearest row holding the older prompt's own text (exactly, or followed by its
`[Image #N]` marks) when that text differs; an older prompt with no such row, or with the
same text, hands that bound to the next older one.
So rows follow the prompts' order, a prompt older than the stored rows gets none, and a
prompt whose own row is missing never takes another prompt's, but for one of the same
text, whose row it cannot be told from. A mid-turn prompt has no
stored row: it searches none and bounds no other prompt's search. A mid-turn prompt
whose `keyOf()` no other listed prompt shares takes the id a `UserMessage` render hook
saw the row drawn under (`drawnRows`, a module Map of the last 1000 texts: a drawing may
not write `$.state`), looked up at the press, never cached; any other prompt with no
stored row gets a toast asking the person to scroll near it once. **Latest** scrolls to the newest
stored row with `block: 'end'`. Enter in the filter goes to the newest row matching the
text it submits.

**State.** `view` (the source check) and `pane` (`filter`, `typed`, `turns`), both for the
session. `turn.start` writes `view` only when it changed: every chat row's `UserMessage`
hook reads it, so a write redraws them all. `session.end` (a `/clear` too) empties `pane`, `drawnRows` and `listed`: the new
conversation's prompts start over.

**The command.** `/vero-torno`, registered in `session.start`, answers `command.run` with
`{ text }`: the name, the slogan, what the plugin does, its state and its options' values.

**Source check.** VeroTorno works only when installed from VeroPlugins or loaded as a
development copy. `refreshSource()` runs first in `session.start` and again on
`turn.start` - every turn while stopped, at most every 10 s (`RECHECK_MS`,
`$.clock.now()`) while working: `sourceOf($.plugin.root)` reads the marketplace off the
root (`<config dir>/plugins/cache/<marketplace>/<plugin>/<version>`; no such segment means
`dev`), and a `home` copy then reads `$.settings.read({ source })` for `user`, `project`
and `local` and asks `legacyCopies()` whether an older copy of `vero-torno` is still enabled
under another marketplace; such a copy counts only when its install folder exists
(`$.fs.exists(cacheDirOf())`, a failed check counting as absent), so a settings line alone
never stops the plugin. `foreign`, or a legacy copy, means **stopped** (`view.source`,
`view.legacy`): every hook's first line is the engine's own behaviour; `session.start`
registers the command and shows one toast; `/vero-torno` answers `stoppedMarkdown()` /
`legacyMarkdown()`; and the `AbovePrompt` hook, otherwise `next(e)`, draws the stopped
row - `stoppedBand()` with a `MOVE_LABELS` button per `moveSteps()` command
(`vero-torno-move:1..4`), or `legacyBand()` with a `REMOVE_LABELS` button per
`removeSteps()` command (`vero-torno-move:remove-1..2`), then `RESTART_NOTE`, then what
`next(e)` drew beneath - with no ×. The old marketplace's removal is offered only for
one named `vero…` (`isVeroMarketplace()`): any other may hold plugins the person uses.
A button puts its command
(`moveSteps()` / `removeSteps()`) into the prompt box with `$.prompt.fill({ mode: 'replace' })` for the
person to press Enter on. A draft in the box (`$.prompt.read()`) is asked about first
(`view.confirmingFill`, `REPLACE_QUESTION`, `vero-torno-move:replace` / `vero-torno-move:cancel`);
a refused fill toasts `fillRefusedToast()`. All texts, keys and rules come from
`hooks/source-check.ts`, the byte-identical copy of VeroPlugins' canonical file; its table
is `tests/source-check.test.ts`. The test seam: a `dev` copy reads
`$.env.get('VERO_TEST_ROOT')` and, when set, takes its source from that path; only a dev
copy consults it, so no installed copy can opt out.

## Gotchas discovered the hard way

- **Never declare `hooks` in `plugin.json`.** `hooks/hooks.json` is auto-discovered;
  naming it in the manifest loads it twice and the plugin fails to load.
- **`hooks.json` names the module and nothing else.** `tests/smoke.sh` asserts the content.
- **Never add a top-level `bin/`.** claude.ai organization distribution rejects it.
- **`version` in `plugin.json` pins the plugin.** The catalog is VeroPlugins; never put
  `version` in its entry.
- **`name` is the user-visible key** in `enabledPlugins`. Renaming needs `renames` in
  VeroPlugins' catalog.
- **`$.plugin` has `name` and `root` only, no provenance.** `<name>@<marketplace>` exists
  on the `plugin.register` event, which a plugin cannot hook for itself; the path is the
  source check.
- **`$.settings.read({ source: 'user' | 'project' | 'local' })`** returns that one file's
  object, `enabledPlugins` included, with no permission prompt; a scope with no file is
  `{}`. In a test it is an op answered with `{ value }`.
- **`$.env.get` takes a string literal**; `claude plugin validate` lists the names read.
  `mock.env` answers it in a test from a fixed set; a test that changes the environment
  between turns answers `env.get` itself.
- **The command name must be a literal** in both `$.command.register` and the
  `command.run` matcher. Through a `const`, `claude plugin validate` lists the hook as a
  gate without `.catch` instead of "answers its own command".
- **Every hook but `session.start`, `turn.start` and `session.end` ends with a `.catch`.**
  A hook that throws is skipped; `claude plugin validate` flags `ui.close`, `tool.call`
  and a render that replaces the engine's drawing without one. The handler is `next(e)`
  on the engine's own events (there it answers what the hook's own `next` settled to and
  runs nothing twice), `{ text: TOAST.error }` for `/vero-torno`, one dim line for the plugin's own pane. A promise nobody
  awaits ends in a `.catch` too: a press goes through `pressed()`, and a toast built from
  a read that may have fallen back is never empty.
- **`/clear` fires `session.end` (`reason: 'clear'`) and no `session.start`.** The
  conversation goes on under a new session id with the same process, state and panes.
  `session.end` resets only what belongs to the conversation; what a later hook needs
  from `session.start` is kept there or worked out again when first needed; a pane left
  open keeps its content. Anything that must outlast the session goes in `$.store`.
- **A test answers every event the plugin's hooks call `next` on** - `ui.render`,
  `turn.start`, `session.end` - or the kit fails with "no implementation".
- **`$.fs` has no delete.** Anything written to disk stays.
- **The mod API is early access.** Re-run `claude plugin validate` and `claude plugin test`
  against each new Claude Code release before cutting one of ours.

## Testing

```bash
tests/smoke.sh                                   # repo invariants
claude plugin test ./plugins/vero-torno              # stopped mode, the source check's table, your tests

claude plugin validate ./plugins/vero-torno          # manifest, hooks module, state contract
claude plugin validate ./plugins/vero-torno --strict # for CI
```

Loading the plugin once with `--plugin-dir` makes the engine write its declarations into
`plugins/vero-torno/.claude-plugin/types/` (self-ignored) and a `tsconfig.json` beside
`plugin.json` (in `.gitignore`); after that, `npx -p typescript tsc -p plugins/vero-torno`
type-checks the module and the tests.

Live, in a scratch repository:

```bash
claude --plugin-dir /path/to/VeroTorno/plugins/vero-torno
```

Send three prompts, one with an image and one typed while Claude is still working. Type
`~~` into the empty box: all three are listed, newest first, each with the first sentence
of its answer, the image's path is no row. Press Go on each: the chat scrolls to it.
Latest goes to the end. Type in the filter box; Enter jumps to the newest match. With a
draft in the box, `~~` and `~~~` type as usual. `/clear`, then `~~`: no prompts yet.

Add a case to the tests for anything you fix in the module, and to `smoke.sh` for
anything in the scripts.

## Cutting a release

**Trigger.** The owner says "update version", "bump the version", "prepare a release" or
anything equivalent. Run the whole procedure; do not start it unprompted, and do not skip
steps because the change looks small.

### 1. Collect every change since the last release

```bash
# tags are plain `v<version>`, e.g. v1.0.0. A pattern that matches nothing fails silently
# and rebuilds a changelog for work already shipped, so keep these two in step.
LAST="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null)"
[ -n "$LAST" ] || LAST="$(git log -1 --format=%H \
    -S'"version"' -- plugins/vero-torno/.claude-plugin/plugin.json)"

git log --no-merges --format='%h %s' "$LAST..HEAD"
git diff --stat "$LAST..HEAD"
git diff "$LAST..HEAD" -- plugins/vero-torno
```

Read the diff, not only the subjects. Keep CI, tests and internal refactors out of the
user-facing notes.

### 2. Propose a number

| What changed | Bump |
| :-- | :-- |
| a command, option or key removed or renamed | major - `2.0.0` |
| a new option, button or capability | minor - `1.1.0` |
| fixes, wording, docs, CI, tests only | patch - `1.0.1` |

### 3. Ask before editing anything

Put it to the owner with `AskUserQuestion`: the computed number first, the neighbouring
ones as alternatives, each labelled with why it fits. Their answer wins. Never bump
without a reply.

### 4. Make the edits

- **`plugins/vero-torno/.claude-plugin/plugin.json`** - `version`. The only place a
  version has any effect. Never also in the marketplace entry.
- **`plugins/vero-torno/CHANGELOG.md`** - a new `## <version> - <YYYY-MM-DD>` at the top,
  user-facing, grouped, never raw commit subjects.
- Anything the release makes untrue in `README.md`, `plugins/vero-torno/README.md` (keep
  them byte-identical) or this file.
- Run `tests/smoke.sh`, `claude plugin test ./plugins/vero-torno` and both
  `claude plugin validate` commands, and report the result.

### 5. Hand back - never execute

No commit, no push, no tag. Stage the edits and hand the owner:

1. The one-line commit message.
2. **Release notes** for the GitHub Release body: the changelog entry as a standalone
   note, opening with one sentence on why anyone should care.
3. The commands:

```bash
git add -A && git commit -m "VeroTorno <version>" && git push
git tag v<version> && git push origin v<version>
gh release create v<version> --title "VeroTorno <version>" --notes-file notes.md
```

### What a release actually is

Users' marketplace is VeroPlugins, whose `vero-torno` entry follows this repository's
**`main`** (a `git-subdir` source, no ref), so pushing a bumped `version` to `main` **is**
the release; the tag and the GitHub Release announce it. The `v<version>` tag also runs
`.github/workflows/release.yml`, which sends `plugin-released` to VeroPlugins (secret
`VEROPLUGINS_DISPATCH_TOKEN`), whose CI then re-checks the entry against this repository.
A fix pushed without a version bump reaches nobody (the cache is keyed by version, at
`~/.claude/plugins/cache/vero-plugins/vero-torno/<version>/`), and unfinished work on
`main` ships the moment the version changes - keep it on a branch. Users update with
`/plugin marketplace update vero-plugins`, then `/plugin update vero-torno@vero-plugins`,
and a restart.

## Open ideas, not implemented

None yet.
