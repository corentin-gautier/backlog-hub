# Changelog

## 0.5.0 — 2026-11-30

### Features

- **claude:** tell Claude it runs in Backlog Hub and how its replies render ([6d4b0e8](https://github.com/corentin-gautier/backlog-hub/commit/6d4b0e8))
- **claude:** copy button on code blocks in replies ([bfeb37e](https://github.com/corentin-gautier/backlog-hub/commit/bfeb37e))
- **claude:** archive and delete earlier conversations from the history list ([f2e03cf](https://github.com/corentin-gautier/backlog-hub/commit/f2e03cf))
- **site:** the shared Ko-fi support band, right after the hero ([04860dc](https://github.com/corentin-gautier/backlog-hub/commit/04860dc))
- **site:** drop the hero waves, kept for the portfolio ([2cb2d4e](https://github.com/corentin-gautier/backlog-hub/commit/2cb2d4e))
- **site:** move the promo page onto the shared design system ([3034ede](https://github.com/corentin-gautier/backlog-hub/commit/3034ede))

## 0.4.0 — 2026-11-28

### Features

- **app:** Cmd+W closes the shown project tab ([59c9b05](https://github.com/corentin-gautier/backlog-hub/commit/59c9b05))
- **chat:** plan usage gauge with its limits popup ([f25ec75](https://github.com/corentin-gautier/backlog-hub/commit/f25ec75))
- **chat:** attach menu, @ file mentions and context window ring ([2033ece](https://github.com/corentin-gautier/backlog-hub/commit/2033ece))
- **home:** app version at the bottom of the home page ([3b2e6cb](https://github.com/corentin-gautier/backlog-hub/commit/3b2e6cb))

### Fixes

- task titles written over several lines in the front matter ([694377b](https://github.com/corentin-gautier/backlog-hub/commit/694377b))

## 0.3.0 — 2026-11-24

### Features

- **chat:** question choices as a list with descriptions and number keys ([7482157](https://github.com/corentin-gautier/backlog-hub/commit/7482157))
- **chat:** Other option and answers recap for Claude's questions ([8d510ed](https://github.com/corentin-gautier/backlog-hub/commit/8d510ed))

## 0.2.1 — 2026-11-22

### Fixes

- **vault:** a doc quoting the marker is not taken for encrypted ([6983ed5](https://github.com/corentin-gautier/backlog-hub/commit/6983ed5))
- **scripts:** stop the running boards after building the fork ([6344e93](https://github.com/corentin-gautier/backlog-hub/commit/6344e93))
- open the boards' external links in the browser ([9538dd5](https://github.com/corentin-gautier/backlog-hub/commit/9538dd5))

## 0.2.0 — 2026-11-22

### Features

- VS Code button only for projects that use VS Code ([dbc3972](https://github.com/corentin-gautier/backlog-hub/commit/dbc3972))

## 0.1.0 — 2026-11-22

First release, as a desktop app for macOS and Windows.

### Desktop app
- Download a `.dmg` (Apple silicon or Intel, signed and notarized) or a Windows installer: everything ships inside, its own Node and the `backlog` CLI. A `backlog` on your PATH (such as the fork) wins.
- The tab bar is the window's title bar; closing the window keeps the app and its Claude conversations running. Opens at login (menu: Open at Login).

### Home
- A card per Backlog.md board, in categories you name, order by drag and drop and fold.
- Coming up: open tasks with a due date across every project, soonest first; tasks labelled `monthly`, `quarterly` or `yearly` come back once done.
- In progress: every task in progress, across projects.
- Light or dark, following your system or picked on the home; the boards follow the theme.
- A tab per open project, reordered by dragging, closed with a middle click.

### Claude Code
- A chat with Claude Code beside each board (Ctrl+`) and a general one on the home page, on the Agent SDK with your own `claude` sign-in.
- Mode and model menus, slash commands, images dropped or pasted, the images Claude reads shown in the chat.
- Subagents shown as blocks with their tools, state and report.
- Links open in the browser, file paths in VS Code at their line, HTML pages in Chrome.

### Encrypted docs (macOS)
- A doc's Encrypt button keeps its body encrypted on disk, unlocked with Touch ID (with the Backlog.md fork).
