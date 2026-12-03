# Changelog

## 1.0.1 - 2026-12-03

### Fixed

- **Go and Latest wait for the chat to scroll**, so the move counts as part of your click
  where Claude Code is strict about that.
- When the chat cannot be scrolled, the message gives Claude Code's reason.

## 1.0.0 - 2026-12-02

### New

- Type `~~` into the empty prompt box, or run `/vero-torno`: a pane lists your prompts in
  this session, newest first, each with the first sentence of Claude's answer.
- **Go** scrolls the chat to that prompt; **Latest** scrolls to the end.
- A filter box keeps only the prompts and answers that hold your words.
- The `trigger` option sets what opens the pane.
- Installs from [VeroPlugins](https://github.com/GomelHawk/VeroPlugins), the one
  marketplace for every Vero plugin. A copy installed from anywhere else pauses and shows,
  above the prompt, the buttons that move it there.
