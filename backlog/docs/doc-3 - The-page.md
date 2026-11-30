---
id: doc-3
title: The page
type: guide
created_date: ''
updated_date: '2026-11-22T16:38:34Z'
---
Plain HTML, CSS and JS in `public/` (`index.html`, `style.css`, `app.js`). Interface text is in French.

## Layout

- Top bar: a Home tab, then one tab per open project.
- Home: today's date (in the browser's language) with the palette and theme switches at its right, "My projects" with the top row's toggles at its right, a row with Coming up, In progress and the general Claude chat (below), then a section per category with its cards, then "Uncategorized" (projects without one; shown only when it has some, or while a card is dragged).
- The + button at the bottom right of the home opens a menu: Add a project, New category. Esc or a click elsewhere closes it.

## Theme

- Light, the system's (default) or dark, picked with the switch beside the date; kept per browser (`theme` in localStorage) and applied before the first paint (inline script in `index.html`, `data-theme` on `<html>`).
- The boards follow it: a board asks for the theme on load and gets every change (postMessage `{ backlogHub: 'theme' }`); its own toggle changes the hub's theme ([Backlog.md fork](/documentation/4/backlog-fork)).
- Palette: Default (Backlog.md's grays and blue) or Paper (warm paper, ink, terracotta; New York titles, SF Mono dates), picked with the switch left of the theme's; kept as `palette` in localStorage, applied before the first paint (`data-palette` on `<html>`). Paper's variables and type overrides are the last section of `style.css`; project colours are `--p0`…`--p7` per palette. The boards keep Backlog.md's palette.

## Categories and order

- Drag a card to reorder it or move it to another section (its category changes); drag a section's heading to reorder the categories; drag a tab to reorder the tabs.
- The chevron before a category's name folds it down to its heading, and back; folded categories are kept per browser (`foldedCats` in localStorage).
- Hovering a heading shows Rename (edit in place, Enter or click away to save, Escape to cancel) and Delete (its projects go to "Uncategorized").
- Categories and the cards' order are saved in `projects.json` (PUT `/api/layout`), so every browser shows the same; the tabs' order is per browser.

## Top row

- Coming up, In progress and Claude side by side in equal columns (stacked under 980px wide).
- Toggle chips beside "My projects" show or hide each part; the shown ones share the row. Hidden parts are kept per browser (`off` in localStorage). A list with no task is hidden, and so is its chip.
- The general chat's header reads "General conversation" (the part's heading already says Claude).
- The lists stretch to the row's height; the chat fills its box, 300px high at least, 460px when it is alone.

## Coming up

- Every open task with a `due_date`, from every project, soonest first; hidden when there are none.
- A row: date block, title, a badge for a recurring task (monthly / quarterly / yearly), the project's dot, name and task id, then how far off it is.
- Orange at 7 days or less, red once past.
- The first 5 rows, then "Show N more" / "Show less".
- Clicking a row opens the project's tab on the task (`/tasks/<id>` in the board).

## In progress

- Every task with the In Progress status, from every project, in the projects' order.
- A row: title, the project's dot, name and task id; same "Show N more" and click as Coming up.

## Cards

- Initial on a coloured avatar: colour from a hash of the name over eight colours, so it stays the same.
- Name and folder (`~`-relative).
- Progress bar: done, then in progress.
- Counts: done, in progress, to do.
- × removes the project from the list after a confirmation (folder and tasks stay).

## Tabs

- Opening a project (its card) adds its tab; × on the tab closes it and drops its iframe. Closing the shown tab shows the next one, or Home. In the desktop app, Cmd+W (File › Close Tab) closes the shown tab; on Home it closes the window (Window › Close Window: Cmd+Shift+W).
- Each open board loads in its own iframe, kept while its tab is open, so it stays where it was left.
- The open tabs, their order and the shown one are remembered (`localStorage`) and reopened at launch.
- Back to Home refreshes the list and counts.

## Claude Code

- ✻ Claude in the top bar (shown on a project tab), or Ctrl+`, shows or hides a chat beside the board with Claude Code in the project folder (`public/claude.js\`): Markdown replies (a copy button on each code block), tool calls (diffs for edits, output on click, the images Claude reads shown under their row), permission and question cards, todo list.
- A subagent (Agent tool) is a block of its own: its type and task, a running / done / failed mark, "N tools" (and "in background"). A click unfolds its brief and the tools it used; its report shows under it when done (a long one folded behind its first line). Its work never goes in the main flow; parallel subagents each get a block. Live, the server tags subagent events with `parent` (the Agent call's id) and sends `{ type: 'agent', id, status, text }` when one ends (its hand-back, `task_notification`); on replay it reads the subagents' own transcripts (`listSubagents`, `getSubagentMessages`) and the `<task-notification>` messages.
- Hiding the panel (×) or switching tabs leaves Claude running; closing the project's tab stops it. The clock lists earlier conversations, + starts a new one, ↗ opens the current one in Terminal.app.
- Images dropped on the panel or pasted in the input show as thumbnails above it (× removes one) and go with the next message; larger than 1568px, they are scaled down first. The sent images show in the message.
- The paperclip opens the attach menu: a search over the project's files and folders (`GET /api/projects/<port>/files`: git's tracked and untracked files without the ignored, else a capped walk; the home's for the general chat), and "From the computer…" (a file dialog). A project file goes as an `@path` mention, which Claude Code reads in; a PDF goes as a document block, a text file (512 KB at most) as a text block wrapped in `<attached-file name="…">`; images as above. Files dropped or pasted go the same way. They show as chips above the input, then by name in the sent message.
- Typing `@` opens the same files under the input's word, filtered as you type (↑↓, Tab or ↵ inserts it; a folder stays open to go into it). Mentions show highlighted in the sent message.
- The gauge beside it shows the plan's usage (as `/usage`), amber from 70% and red from 90% on the highest limit: a click shows each limit (current session, weekly, per model) with its reset time, extra usage when on, and the conversation's cost and lines changed while it runs. The server asks Claude Code (`usage_EXPERIMENTAL…`, experimental in the SDK) on each opening and after a turn when older than a minute; without a running conversation, through a short-lived one. The limits are the account's, shared by every chat.
- The ring at the right of the bar shows the share of the context window used (amber from 70%, red from 90%). After each turn the server asks Claude Code (`getContextUsage`, summary); a conversation read back shows the tokens of its last reply against its model's window. A click shows the breakdown by category (as `/context`) and "Compact the conversation" (`/compact`).
- ↵ sends, ⇧↵ adds a line, Esc (or ■) stops Claude. The chip under the input cycles the permission mode (ask, accept edits, plan, auto).
- Typing `/` opens the project's slash commands and skills, filtered as you type: ↑↓ to move, Tab completes, ↵ completes or sends one without arguments, Esc closes. `/clear` (new conversation) and `/resume` (the history) are handled by the page; the rest go to Claude Code, and the output of `/context`, `/usage`… shows as a reply.
- A click on an image in the chat shows it full size over the page (click or Esc closes it; "Open file" when it has a file).
- The log follows the bottom while it is there (new rows, images loading, "Claude is working…"); scrolling up stops that until back at the bottom.
- Drag the panel's left edge to resize it; the width and which panels are open are remembered (`localStorage`).

## Installing as an app

- Safari: File › Add to Dock. Chrome: install icon at the right of the address bar.
- `manifest.webmanifest` and a do-nothing service worker (`sw.js`) make it installable; every request goes to the local server.
- Icons: `public/icon.svg`; PNGs with `rsvg-convert -w 512 public/icon.svg -o public/icon-512.png` (and 192).
