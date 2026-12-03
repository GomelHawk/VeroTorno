# Changelog

## 1.0.3 - 2026-12-03

### Changed

- **Copy takes the prompt cleaned and on one line**, its first 2,000 characters: no
  control characters reach the clipboard, and a very long pasted prompt is not kept whole.

## 1.0.2 - 2026-12-03

### Changed

- **In the desktop app the list has Copy instead of Go.** The app does not let a plugin
  scroll the chat, so Go and Latest are not shown there. A note says so, and **Copy** puts a
  prompt's whole text on the clipboard, to paste into the app's own search (`ctrl+f`).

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
