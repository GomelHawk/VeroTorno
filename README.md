<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroTorno/main/assets/horizontal-logo.png"
       alt="VeroTorno - Find. Click. Go."
       width="600">
</p>

<p align="center">
  <a href="https://github.com/GomelHawk/VeroTorno/actions/workflows/ci.yml"><img src="https://github.com/GomelHawk/VeroTorno/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/GomelHawk/VeroTorno/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-plugin-8a63d2.svg" alt="Claude Code plugin">
</p>

A long session with Claude grows into pages of text. When you want to look again at
something you asked an hour ago, and at what Claude said back, you scroll and scroll and
read every screen on the way.

VeroTorno adds a short list instead: type `~~` into the empty prompt box and a pane shows
every prompt you sent in this session, newest first, each with the first sentence of
Claude's answer. Click **Go**
next to one and the chat jumps straight to it; **Latest** takes you back to the end.

<p align="center">
  <img src="https://raw.githubusercontent.com/GomelHawk/VeroTorno/main/assets/promo.png"
       alt="VeroTorno at work in Claude Code"
       width="840">
</p>

## What you get

- **`~~` opens the list** when the prompt box is empty. With a draft in the box, run
  `/vero-torno` instead: your draft stays as it was.
- **Every prompt, with its answer.** Each row is your prompt and, under it, the first
  sentence Claude wrote back: usually the start of its answer, sometimes a short note on
  what it was about to do. Prompts you type while Claude is still working are in the list
  too.
- **Go jumps there.** The chat scrolls to that prompt. **Latest** brings you back to the
  end of the conversation.
- **A filter.** Type a few words in the box at the top: only the prompts and answers that
  hold them stay. Enter jumps to the newest one that matches.
- **Nothing written anywhere.** The list is read from the conversation you have open.

## Install

Two commands, typed inside Claude Code. Type the first, press Enter and wait for
`✔ Successfully added marketplace: vero-plugins`, then type the second:

```
/plugin marketplace add GomelHawk/VeroPlugins
```

```
/plugin install vero-torno@vero-plugins
```

Then restart Claude Code. If you already added VeroPlugins for another Vero plugin, only
the second command is needed. There is nothing to configure and no API key involved.

> Type each line on its own. If a panel appears asking for a `marketplace source`, it
> wants only `GomelHawk/VeroPlugins` and nothing else on the line.

Prefer a terminal? The same two commands work there, back to back:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins
claude plugin install vero-torno@vero-plugins
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `GomelHawk/VeroPlugins`, then **Add plugin**.

To check it took, type `/vero-torno`: it describes the plugin.

**Only from VeroPlugins.** VeroTorno works only when installed from VeroPlugins. A copy
installed from anywhere else pauses and shows, above the prompt, the buttons that move
it here: press them one after another, pressing Enter after each, then restart Claude
Code. VeroTorno keeps no data of its own, so nothing is lost on the way.

<details>
<summary>Installing from a copy of this repository</summary>

```bash
git clone https://github.com/GomelHawk/VeroTorno
cd VeroTorno
./install.sh                                    # for you, in every project
./install.sh --scope project ~/work/our-app     # for everyone who works in our-app
```

`install.sh` checks the plugin and installs it from VeroPlugins. `--scope project DIR`
writes VeroTorno into `DIR/.claude/settings.json` - VeroPlugins and the plugin, never the
path of your copy - so once that file is committed, everyone who trusts the folder gets
VeroTorno without installing anything themselves. `--scope local DIR` does the same in
`DIR/.claude/settings.local.json`, for you alone. Without a copy of the repository, the
same team install is two commands run inside that project:

```bash
claude plugin marketplace add GomelHawk/VeroPlugins --scope project
claude plugin install vero-torno@vero-plugins --scope project
```
</details>

## Using it

**Type `~~`** into the empty prompt box (or run `/vero-torno`, which also works with a
draft in the box). The pane opens with the keys in its filter box:

```
╭ VeroTorno ────────────────────────────────────────────────╮
│ type to filter prompts and answers                        │
│ [ ⤓ Latest ]                                              │
│                                                           │
│ [ Go ] 3. now make the logo darker                        │
│    ↳ I darkened the background and kept the accent.       │
│                                                           │
│ [ Go ] 2. why does the login test fail?                   │
│    ↳ The test still uses the old password field.          │
│                                                           │
│ [ Go ] 1. fix the login bug                               │
│    ↳ Fixed it in auth.ts.                                 │
╰───────────────────────────────────────────────────────────╯
```

**Press Go** on a row and the chat scrolls to that prompt, with Claude's answer under it.
**Latest** scrolls back to the end. Type in the filter box to keep only the rows that hold
those words; Enter jumps to the newest of them. Esc closes the pane. If the chat cannot
be scrolled where you are, a short message says why.

**In the desktop app** a plugin cannot scroll the chat, so the list has no **Go** and no
**Latest** there. Use it to find the prompt, press **Copy** on its row to put the prompt's
text on the clipboard, and paste it into the app's own search (`ctrl+f`).

| Key or button | What it does |
| :-- | :-- |
| `~~` in the empty prompt box | opens the list |
| `/vero-torno` | opens the list and describes the plugin; your draft stays |
| **Go** | scrolls the chat to that prompt (terminal) |
| **Copy** | in the desktop app, in place of Go: copies that prompt's text, on one line (its first 2,000 characters) |
| **Latest** (`l`) | scrolls the chat to the end (terminal) |
| typing in the box | filters the list |
| Enter in the box | jumps to the newest row that matches |
| Esc | closes the pane |

The list shows the prompts of the conversation you have open: after `/clear` it starts
again. When the conversation is compacted (by `/compact`, or by Claude Code on its own
when the conversation gets long), the list starts from there: earlier prompts are no
longer in it. With anything else in the prompt box, `~~` is typed as usual, so
`~~strike~~` and a `~~~` block work in a draft. A prompt typed while Claude was still
working shows its Go once its row has been drawn in the chat at least once, unless another
prompt in the list begins with the same 100 characters: if Go says it cannot find it,
scroll near it once and press Go again.

## Options

Change them in `/config`, under VeroTorno.

| Option | Default | What it does |
| :-- | :-- | :-- |
| `trigger` | `~~` | What opens the list when typed into the empty prompt box: two to four punctuation characters, such as `;;` or `!?`. `@@`, `##`, `//` and `--` are not accepted; a value that is not accepted means `~~`. `/vero-torno` shows the one in use. |

## Updating

Nothing updates by itself, and Claude Code will not tell you a new version exists. New
versions are announced at
[github.com/GomelHawk/VeroTorno/releases](https://github.com/GomelHawk/VeroTorno/releases);
watch the repository if you want an email.

Inside Claude Code, one command at a time, same as installing:

```
/plugin marketplace update vero-plugins
```

```
/plugin update vero-torno@vero-plugins
```

Then restart Claude Code. From a terminal, where you can run them back to back:

```bash
claude plugin marketplace update vero-plugins
claude plugin update vero-torno@vero-plugins
```

`claude plugin list` shows which version you have.

## Uninstalling

Inside Claude Code:

```
/plugin uninstall vero-torno@vero-plugins
```

or, from a clone, `./uninstall.sh` (`./uninstall.sh --scope project ~/work/our-app` for a
project install). VeroTorno writes no files anywhere; nothing is left behind. The
VeroPlugins marketplace stays registered for your other Vero plugins.

## Requirements

Claude Code with plugin support, in the terminal or the desktop app. Nothing else to install.

## Contributing

How to test changes, what CI checks and how releases reach users are in
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
