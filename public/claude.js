// Claude beside each board: a chat with the project's Claude Code conversation, run on the server
// (claude.js) and streamed over a WebSocket as simple events. Uses `frames`, `projects`, `api`,
// `stored` and `store` from app.js, `marked` and `DOMPurify` from vendor/.
const Claude = (() => {
	const panels = {}; // port -> { el, log, socket, tools, draft, busy, mode }
	const shown = new Set(stored('claude', [])); // ports whose panel is open
	const MODES = { default: 'Ask before acting', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto' };
	const SHORT = { default: 'Ask', acceptEdits: 'Edit', plan: 'Plan', auto: 'Auto' };
	const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
	const ICONS = {
		default: icon('M8 2.2 12.8 4v3.6c0 2.9-2 5-4.8 6.2C5.2 12.6 3.2 10.5 3.2 7.6V4Z'),
		acceptEdits: icon('M10.2 3.3l2.5 2.5-6.9 6.9H3.3v-2.5Z'),
		plan: icon('M3 4.5h10M3 8h10M3 11.5h6'),
		auto: icon('M9 1.8 3.8 9h4.1l-.9 5.2L12.2 7H8.1Z'),
		send: icon('M8 12.5v-9M4 7.5l4-4 4 4'),
		attach: icon('M13.2 7.6 8.1 12.7a3.3 3.3 0 0 1-4.7-4.7l5.4-5.4a2.2 2.2 0 0 1 3.1 3.1L6.5 11a1.1 1.1 0 0 1-1.6-1.6l4.8-4.8'),
		file: icon('M4 1.8h5l3 3v9.4H4ZM9 1.8v3h3'),
		folder: icon('M1.8 4V13h12.4V5.4H7.6L6.2 4Z'),
		usage: icon('M1.9 12.6a6.1 6.1 0 1 1 12.2 0M8 11.3l3-3.4M8 12.8a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z'),
		upload: icon('M8 10.5V2.5M5 5.3l3-2.8 3 2.8M2.5 10v3.5h11V10'),
		copy: icon('M5.5 5.5V2.8h7.7v7.7h-2.7M2.8 5.5h7.7v7.7H2.8Z'),
		copied: icon('M3.5 8.5 6.5 11.5 12.5 4.5'),
		stop: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5"/></svg>',
	};
	const ORDER = ['default', 'acceptEdits', 'plan', 'auto'];
	const HINTS = { default: 'Claude asks before each edit or command', acceptEdits: 'Edits files without asking', plan: 'Explores and proposes a plan, changes nothing', auto: 'Acts alone, asks only for risky actions' };

	const setWidth = (px) => document.body.style.setProperty('--claude-width', `${px}px`);
	setWidth(stored('claudeWidth', 460));

	const h = (tag, className, text) => {
		const el = document.createElement(tag);
		if (className) el.className = className;
		if (text != null) el.textContent = text;
		return el;
	};
	const REMOTE = /^(https?:|mailto:|data:|blob:)/i;
	const PATH = /^(~|\.{0,2}\/|[\w.-]+\/)?[\w .@+-]*(\/[\w .@+-]+)*\.[a-z]\w{0,7}(:\d+){0,2}$/i;

	// Markdown to safe HTML; local images load through the server, file paths in code become clickable.
	function markdown(text, port) {
		const t = document.createElement('template');
		t.innerHTML = DOMPurify.sanitize(marked.parse(text, { breaks: true }));
		t.content.querySelectorAll('img').forEach((img) => {
			const src = img.getAttribute('src') || '';
			if (REMOTE.test(src)) return;
			img.dataset.path = src;
			img.src = `/api/projects/${port}/image?path=${encodeURIComponent(src)}`;
		});
		t.content.querySelectorAll('a').forEach((a) => {
			a.target = '_blank';
			a.rel = 'noopener';
			a.title = a.getAttribute('href') || '';
		});
		// Code blocks get a copy button (handled in openLinks).
		t.content.querySelectorAll('pre').forEach((pre) => {
			const button = h('button', 'copy');
			button.type = 'button';
			button.title = 'Copy';
			button.innerHTML = ICONS.copy;
			pre.prepend(button);
		});
		t.content.querySelectorAll(':not(pre) > code').forEach((code) => {
			if (!code.closest('a') && PATH.test(code.textContent.trim())) code.classList.add('path');
		});
		return t.innerHTML;
	}

	// Clicks in the chat: images zoom in the page; links and paths are opened by the server so the app never
	// navigates away: web links in the default browser, files on the Mac (code in VS Code at its line).
	function openLinks(panel) {
		const open = (ref) => api(`projects/${panel.port}/open`, 'POST', { path: ref });
		panel.log.addEventListener('click', (event) => {
			const img = event.target.closest('.md img, .me img');
			if (img) return zoom(img.src, img.dataset.path && (() => open(img.dataset.path)));
			const copy = event.target.closest('.md pre > .copy');
			if (copy) return copyCode(copy);
			const link = event.target.closest('.md a, .md code.path');
			if (!link) return;
			event.preventDefault();
			open(link.tagName === 'A' ? link.getAttribute('href') : link.textContent.trim());
		});
	}

	// The code block's text to the clipboard; the icon turns into a check for a moment.
	function copyCode(button) {
		const pre = button.parentElement;
		const text = (pre.querySelector('code') || pre).textContent.replace(/\n$/, '');
		navigator.clipboard.writeText(text).then(() => {
			button.innerHTML = ICONS.copied;
			button.classList.add('done');
			clearTimeout(button.timer);
			button.timer = setTimeout(() => (button.innerHTML = ICONS.copy, button.classList.remove('done')), 1200);
		});
	}

	// An image full size over the page; a click or Esc closes it, "Open" opens its file when it has one.
	function zoom(src, openFile) {
		const box = h('div', 'zoom');
		const img = Object.assign(h('img'), { src });
		box.append(img);
		if (openFile) {
			const button = h('button', 'btn', 'Open file');
			button.onclick = (event) => (event.stopPropagation(), openFile());
			box.append(button);
		}
		const close = () => (box.remove(), removeEventListener('keydown', key, true));
		const key = (event) => event.key === 'Escape' && (event.stopPropagation(), close());
		box.onclick = close;
		addEventListener('keydown', key, true);
		document.body.append(box);
	}
	const modelName = (id) => (id || '').replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1').replace(/^\w/, (c) => c.toUpperCase());

	function send(panel, message) {
		if (panel.socket?.readyState === WebSocket.OPEN) panel.socket.send(JSON.stringify(message));
	}

	// ---- rendering ----

	const nearBottom = (log) => log.scrollHeight - log.scrollTop - log.clientHeight < 80;

	// The log stays at the bottom while it was there: on new rows, the typing line showing, images loading.
	function follow(panel) {
		const { log } = panel;
		panel.stick = true;
		log.addEventListener('scroll', () => (panel.stick = nearBottom(log)));
		const keep = () => panel.stick && (log.scrollTop = log.scrollHeight);
		new MutationObserver(keep).observe(log, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open'] });
		log.addEventListener('load', keep, true);
		new ResizeObserver(keep).observe(log);
	}
	function append(panel, el) {
		const stick = nearBottom(panel.log);
		panel.log.insertBefore(el, panel.typing);
		if (stick) panel.log.scrollTop = panel.log.scrollHeight;
	}

	// A path relative to the project folder.
	const short = (panel, file) => (file || '').replace(panel.dir + '/', '');

	function describe(panel, name, input) {
		const i = input || {};
		const label = {
			Read: () => short(panel, i.file_path), Write: () => short(panel, i.file_path), Edit: () => short(panel, i.file_path),
			Bash: () => i.description || i.command, Grep: () => i.pattern, Glob: () => i.pattern,
			WebFetch: () => i.url, WebSearch: () => i.query, Task: () => i.description, Agent: () => i.description, Skill: () => i.skill,
		}[name]?.();
		return label || '';
	}

	function diff(input) {
		const pre = h('pre');
		const lines = (text, sign, cls) => (text || '').split('\n').forEach((line) => pre.append(h('span', cls, `${sign} ${line}\n`)));
		if (input.old_string != null) lines(input.old_string, '−', 'd');
		lines(input.new_string ?? input.content, '+', 'a');
		return pre;
	}

	// ---- subagents ----
	// An Agent call is a block: its type and task, a state mark, the tools it used (folded), its report when done.

	function agent(panel, { id, input }) {
		const block = h('div', 'tool agent');
		const run = h('details', 'run');
		const summary = h('summary');
		block.count = h('span', 'n');
		summary.append(h('span', 'state'), h('b', '', input.subagent_type || 'Agent'));
		if (input.description) summary.append(h('code', '', input.description));
		summary.append(block.count);
		block.steps = h('div', 'steps');
		run.append(summary);
		if (input.prompt) run.append(h('pre', 'prompt', input.prompt));
		run.append(block.steps);
		block.append(run);
		block.used = 0;
		block.bg = Boolean(input.run_in_background);
		count(block);
		panel.tools[id] = block;
		return block;
	}

	function count(block) {
		const parts = [block.used ? `${block.used} tool${block.used > 1 ? 's' : ''}` : '', block.bg && !block.matches('.ok, .failed') ? 'in background' : ''];
		block.count.textContent = parts.filter(Boolean).join(' · ');
	}

	// The report under the block; a long one is folded behind its first line.
	function report(panel, block, text) {
		block.querySelector(':scope > .report')?.remove();
		if (!text?.trim()) return;
		const md = h('div', 'md');
		md.innerHTML = markdown(text, panel.port);
		let el = md;
		if (text.length > 600 || text.split('\n').length > 10) {
			el = h('details');
			el.append(h('summary', '', text.trim().split('\n')[0].replace(/[#*`_>]/g, '').trim()), md);
		}
		el.classList.add('report');
		block.append(el);
	}

	function finish(block, failed) {
		block.classList.toggle('ok', !failed);
		block.classList.toggle('failed', failed);
		count(block);
	}

	// The Agent call returned: launched in the background, or done with its report (unless its hand-back gave it).
	function agentResult(panel, block, { error, text = '' }) {
		if (!error && /^\s*Async agent launched/.test(text)) return (block.bg = true), count(block);
		finish(block, error);
		if (/report was delivered to you as a message/.test(text)) return;
		let body = text.replace(/\n*agentId: [\s\S]*$/, '');
		if (body.split('\n').every((line) => !line.trim() || line.startsWith('  '))) body = body.replace(/^ {2}/gm, '');
		report(panel, block, body.trim());
	}

	function agentEvent(panel, { id, status, text }) {
		const block = panel.tools[id];
		if (!block?.classList.contains('agent')) return;
		if (status) finish(block, status !== 'completed');
		if (text) report(panel, block, text);
	}

	function tool(panel, { id, name, input, parent }) {
		// Asked in its own card; once answered, a recap of the questions and answers takes this place.
		if (name === 'AskUserQuestion') {
			if (parent) return;
			const recap = h('div', 'recap');
			recap.hidden = true;
			recap.questions = (input?.questions || []).map((q) => q.question);
			return append(panel, (panel.tools[id] = recap));
		}
		// A subagent's tool goes in its block (never in the conversation), folded with the others.
		const block = parent && panel.tools[parent];
		if (parent && !block?.steps) return;
		const place = (el) => (block ? (block.steps.append(el), block.used++, count(block)) : append(panel, el));
		if (name === 'TodoWrite') {
			const box = h('div', 'todos');
			for (const todo of input.todos || []) box.append(h('div', todo.status, `${{ completed: '☑', in_progress: '◐' }[todo.status] || '☐'} ${todo.content}`));
			return place(box);
		}
		if (name === 'Agent' || name === 'Task') return place(agent(panel, { id, input: input || {} }));
		const row = h('details', 'tool');
		const summary = h('summary');
		const state = h('span', 'state');
		const label = describe(panel, name, input);
		summary.append(state, h('b', '', name));
		if (label) summary.append(h('code', '', label));
		if (name === 'Edit' || name === 'Write') {
			const added = (input.new_string ?? input.content ?? '').split('\n').length;
			const removed = input.old_string != null ? input.old_string.split('\n').length : 0;
			const count = h('span', 'n');
			count.append(h('span', 'a', `+${added}`), removed ? h('span', 'd', ` −${removed}`) : '');
			summary.append(count);
			row.append(summary, diff(input));
		} else {
			row.append(summary);
			if (name === 'Bash' && input.command) row.append(h('pre', 'cmd', `$ ${input.command}`));
		}
		if (name === 'Read') row.dataset.path = input.file_path || '';
		panel.tools[id] = row;
		place(row);
	}

	function result(panel, event) {
		const { id, error, text, images } = event;
		const row = panel.tools[id];
		if (!row) return;
		if (row.classList.contains('agent')) return agentResult(panel, row, event);
		if (row.classList.contains('recap')) return recap(row, event);
		row.classList.add(error ? 'failed' : 'ok');
		if (text && !['Edit', 'Write'].includes(row.querySelector('b').textContent)) row.append(h('pre', 'out', text));
		// An image Claude read, under its row; a click opens the file.
		if (images?.length) {
			const box = h('div', 'md read');
			for (const src of images) {
				const img = Object.assign(h('img'), { src, title: row.dataset.path || '' });
				if (row.dataset.path) img.dataset.path = row.dataset.path;
				box.append(img);
			}
			const stick = nearBottom(panel.log);
			row.after(box);
			if (stick) panel.log.scrollTop = panel.log.scrollHeight;
		}
	}

	// The answers given, from the result (live) or read back from its text (a transcript): "Q"="A", "Q2"="A2".
	function recap(box, { error, text = '', answers }) {
		if (!answers && !error) {
			answers = {};
			const starts = box.questions.map((q) => text.indexOf(`"${q}"="`));
			box.questions.forEach((q, i) => {
				if (starts[i] < 0) return;
				const from = starts[i] + q.length + 4;
				const next = starts.slice(i + 1).find((n) => n > from);
				const to = next != null ? text.lastIndexOf('"', next - 3) : text.lastIndexOf('"');
				if (to >= from) answers[q] = text.slice(from, to);
			});
		}
		for (const q of box.questions) box.append(h('div', 'q', q), h('div', 'a', error ? 'Skipped' : answers[q] || '—'));
		box.classList.toggle('skipped', Boolean(error));
		box.hidden = false;
	}

	function ask(panel, { id, name, input, title }) {
		const card = h('div', 'ask');
		card.dataset.ask = id;
		const answer = (choice, answers) => send(panel, { type: 'answer', id, choice, answers });
		if (name === 'AskUserQuestion') {
			const answers = {};
			const questions = input.questions || [];
			// One click answers a lone single-choice question; otherwise (or with Other) the Answer button sends.
			const quick = questions.length === 1 && !questions[0].multiSelect;
			const submit = h('button', 'btn primary', 'Answer');
			const ready = () => (submit.disabled = questions.some((q) => !answers[q.question]));
			const lists = [];
			for (const q of questions) {
				if (q.header) card.append(h('div', 'head', q.header));
				card.append(h('div', 'q', q.question));
				const list = h('div', 'choices');
				const row = (n, body) => {
					const el = h('div', 'choice');
					el.append(h('span', 'key', String(n)), body);
					list.append(el);
					return el;
				};
				const text = Object.assign(h('input'), { placeholder: 'Other: type your answer' });
				const update = () => {
					const picked = [...list.querySelectorAll('.choice.on')].map((el) => (el.contains(text) ? text.value.trim() : el.dataset.label)).filter(Boolean);
					answers[q.question] = picked.join(', ');
					if (quick) submit.hidden = !other.classList.contains('on');
					ready();
				};
				const pick = (el, on = q.multiSelect ? !el.classList.contains('on') : true) => {
					if (!q.multiSelect) list.querySelectorAll('.choice').forEach((c) => c.classList.remove('on'));
					el.classList.toggle('on', on);
					update();
				};
				q.options.forEach((option, i) => {
					const body = h('span', 'body');
					const label = option.label.replace(/\s*\(Recommended\)$/i, '');
					body.append(h('b', '', label));
					if (label !== option.label) body.append(h('span', 'badge', 'Recommended'));
					if (option.description) body.append(h('small', '', option.description));
					const el = row(i + 1, body);
					el.dataset.label = option.label;
					el.onclick = () => (pick(el), quick && answer('allow', answers));
				});
				const other = row(q.options.length + 1, text);
				other.classList.add('other');
				other.onclick = (e) => (pick(other, e.target === text || undefined), other.classList.contains('on') && text.focus());
				text.oninput = () => (other.classList.contains('on') ? update() : pick(other, true));
				text.onkeydown = (e) => {
					if (e.key !== 'Enter') return;
					e.preventDefault();
					e.stopPropagation();
					if (!submit.disabled) submit.click();
				};
				card.append(list);
				lists.push({ q, list });
			}
			// Keys: 1–n pick in the question being answered (the focused one, else the first unanswered); Enter sends.
			card.tabIndex = -1;
			card.onkeydown = (e) => {
				if (e.target.tagName === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
				if (e.key === 'Enter' && !submit.disabled) return e.preventDefault(), submit.click();
				const current = lists.find(({ list }) => list.contains(document.activeElement)) || lists.find(({ q }) => !answers[q.question]) || lists[0];
				const choice = current?.list.querySelectorAll('.choice')[Number(e.key) - 1];
				if (choice) e.preventDefault(), choice.click();
			};
			const n = Math.max(...questions.map((q) => q.options.length + 1));
			const row = h('div', 'foot');
			const skip = h('button', 'link', 'Skip');
			skip.onclick = () => answer('deny');
			row.append(h('span', 'hint', quick ? `1–${n} to pick` : `1–${n} to pick · Enter to send`), skip, submit);
			card.append(row);
			submit.hidden = quick;
			ready();
			submit.onclick = () => answer('allow', answers);
			append(panel, card);
			return card.focus({ preventScroll: true });
		} else {
			card.append(h('div', 'q', title || `Claude wants to use ${name}`));
			const detail = input.command || input.file_path || input.url;
			if (detail) card.append(h('pre', '', detail));
			if (name === 'Edit' || name === 'Write') card.append(diff(input));
			if (name === 'ExitPlanMode' && input.plan) card.querySelector('.q').insertAdjacentHTML('afterend', `<div class="md">${markdown(input.plan, panel.port)}</div>`);
			const row = h('div', 'row');
			for (const [choice, text] of [['allow', 'Allow'], ['always', 'Always allow'], ['deny', 'Deny']]) {
				const button = h('button', choice === 'allow' ? 'btn primary' : 'btn', text);
				button.onclick = () => answer(choice);
				row.append(button);
			}
			card.append(row);
		}
		append(panel, card);
	}

	function setDraft(panel, text) {
		if (!text) return panel.draft?.remove(), (panel.draft = null);
		if (!panel.draft) append(panel, (panel.draft = h('div', 'ai md')));
		panel.draftText = text;
		if (panel.drawing) return;
		panel.drawing = requestAnimationFrame(() => {
			panel.drawing = null;
			if (!panel.draft) return;
			const stick = nearBottom(panel.log);
			panel.draft.innerHTML = markdown(panel.draftText, panel.port);
			if (stick) panel.log.scrollTop = panel.log.scrollHeight;
		});
	}

	function setBusy(panel, value) {
		panel.busy = value;
		panel.typing.hidden = !value;
		panel.el.classList.toggle('busy', value);
		if (!value) setDraft(panel, '');
		sendState(panel);
	}

	function sendState(panel) {
		const empty = !panel.input.value.trim() && !panel.images.length && !panel.files.length;
		const stop = panel.busy && empty;
		panel.sendButton.classList.toggle('stop', stop);
		panel.sendButton.innerHTML = stop ? ICONS.stop : ICONS.send;
		panel.sendButton.classList.toggle('idle', !stop && empty);
		panel.sendButton.title = stop ? 'Stop (Esc)' : 'Send (↵)';
	}

	function info(panel, { model, choice, mode, models }) {
		panel.mode = mode;
		panel.choice = choice || 'default';
		if (models?.length) panel.models = models;
		const chosen = choice && panel.models.find((m) => m.value === choice);
		panel.modelChip.innerHTML = '<span></span><i class="caret"></i>';
		panel.modelChip.firstChild.textContent = chosen?.name || modelName(model) || 'Model';
		panel.modelChip.hidden = !model && !panel.models.length;
		panel.modeChip.dataset.mode = mode;
		panel.modeChip.innerHTML = `${ICONS[mode] || ''}<span></span><i class="caret"></i>`;
		panel.modeChip.children[1].textContent = SHORT[mode] || mode || '…';
		panel.modeChip.title = MODES[mode] || mode || '';
	}

	// A menu over the composer (the model or the mode); one open at a time, closed by a pick, a click elsewhere or Esc.
	function menu(panel, chip, items, current, pick) {
		const open = panel.menu;
		closeMenu(panel);
		if (open?.chip === chip) return;
		const box = h('div', 'pick');
		box.classList.toggle('right', chip === panel.modelChip);
		for (const item of items) {
			const row = h('button', item.value === current ? 'opt on' : 'opt');
			row.type = 'button';
			if (item.mode) row.dataset.mode = item.mode;
			row.innerHTML = item.icon || '';
			const text = h('span', 'text');
			text.append(h('b', '', item.label), item.hint ? h('span', 'hint', item.hint) : '');
			row.append(text, h('span', 'check', item.value === current ? '✓' : ''));
			row.onclick = () => (closeMenu(panel), pick(item.value));
			box.append(row);
		}
		popup(panel, chip, box, 340);
		box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
	}

	// Shows a menu box after its button, no higher than the space between the panel's header and the composer.
	function popup(panel, chip, box, height) {
		chip.after(box);
		chip.classList.add('open');
		box.style.maxHeight = `${Math.min(height, panel.el.querySelector('.composer').getBoundingClientRect().top - panel.log.getBoundingClientRect().top - 10)}px`;
		const outside = (event) => !box.contains(event.target) && !chip.contains(event.target) && closeMenu(panel);
		const key = (event) => event.key === 'Escape' && (event.stopPropagation(), closeMenu(panel), panel.input.focus());
		document.addEventListener('pointerdown', outside, true);
		document.addEventListener('keydown', key, true);
		panel.menu = { chip, box, off: () => (document.removeEventListener('pointerdown', outside, true), document.removeEventListener('keydown', key, true)) };
	}

	function closeMenu(panel) {
		if (!panel.menu) return;
		panel.menu.off();
		panel.menu.box.remove();
		panel.menu.chip.classList.remove('open');
		panel.menu = null;
	}

	function render(panel, event) {
		switch (event.type) {
			case 'user': {
				const el = h('div', 'me');
				el.append(...mentions(event.text));
				if (event.attached?.length) el.prepend(h('div', 'files'));
				for (const name of event.attached || []) el.firstChild.append(fileChip(name));
				if (event.images?.length) {
					const row = h('div', 'shots');
					for (const src of event.images) row.append(Object.assign(h('img'), { src }));
					el.prepend(row);
				}
				return append(panel, el);
			}
			case 'context': return context(panel, event);
			case 'usage': return usage(panel, event);
			case 'text': {
				setDraft(panel, '');
				const el = h('div', 'ai md');
				el.innerHTML = markdown(event.text, panel.port);
				return append(panel, el);
			}
			case 'delta': return setDraft(panel, (panel.draft ? panel.draftText : '') + event.text);
			case 'tool': return tool(panel, event);
			case 'result': return result(panel, event);
			case 'agent': return agentEvent(panel, event);
			case 'ask': return ask(panel, event);
			case 'answered': return panel.log.querySelector(`[data-ask="${event.id}"]`)?.remove();
			case 'error': return append(panel, h('div', 'error', event.text));
			case 'busy': return setBusy(panel, event.value);
			case 'info': return info(panel, event);
			case 'commands': return setCommands(panel, event.list);
			case 'reset': {
				panel.log.replaceChildren(panel.typing);
				panel.tools = {};
				panel.draft = null;
				const answered = new Set(event.events.filter((e) => e.type === 'answered').map((e) => e.id));
				for (const e of event.events) if (!(e.type === 'ask' && answered.has(e.id)) && e.type !== 'answered') render(panel, e);
				if (!event.events.length) panel.log.prepend(h('div', 'empty', panel.port === 'home' ? 'A question, an idea, a task outside any project? Ask Claude.' : `Claude Code in ${panel.place}. Ask it anything.`));
				setBusy(panel, event.busy);
				if (event.draft) setDraft(panel, event.draft);
				info(panel, event);
				context(panel, event.context);
				if (event.usage) usage(panel, event.usage);
				setCommands(panel, event.commands || []);
				panel.log.scrollTop = panel.log.scrollHeight;
			}
		}
	}

	// ---- attachments ----
	// Images dropped on the panel or pasted, the project's files picked in the attach menu (sent as @ mentions),
	// and files from the computer (a PDF or a text file, sent with their content): shown above the input
	// (× removes one), sent with the next message.

	const MAX_SIDE = 1568; // larger images are scaled down (Claude would anyway), keeping the message small
	const MAX_TEXT = 512 * 1024;
	function readImage(file) {
		return new Promise((resolve) => {
			const url = URL.createObjectURL(file);
			const img = new Image();
			img.onload = () => {
				const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
				const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
				canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
				URL.revokeObjectURL(url);
				resolve(file.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png'));
			};
			img.onerror = () => (URL.revokeObjectURL(url), resolve(null));
			img.src = url;
		});
	}

	const dataUrl = (file) => new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.onerror = () => resolve(null);
		reader.readAsDataURL(file);
	});

	// A file from the computer: a PDF as a data URL, a text file as its text; a binary one is refused.
	async function readFile(file) {
		if (file.type === 'application/pdf') return { name: file.name, pdf: await dataUrl(file) };
		if (file.size > MAX_TEXT) return null;
		const text = await file.text().catch(() => null);
		return text != null && !text.includes('\0') ? { name: file.name, text } : null;
	}

	function fileChip(name, remove) {
		const chip = h('span', 'file');
		chip.innerHTML = name.endsWith('/') ? ICONS.folder : ICONS.file;
		chip.title = name;
		chip.append(h('span', '', name.replace(/\/$/, '').split('/').pop() + (name.endsWith('/') ? '/' : '')));
		if (remove) {
			const x = h('button', '', '×');
			x.type = 'button';
			x.title = 'Remove';
			x.onclick = remove;
			chip.append(x);
		}
		return chip;
	}

	// The thumbnails and the file chips above the input.
	function setAttachments(panel, images = panel.images, files = panel.files) {
		panel.images = images;
		panel.files = files;
		panel.shots.hidden = !images.length && !files.length;
		panel.shots.replaceChildren(...images.map((src, i) => {
			const item = h('span', 'shot');
			const remove = h('button', '', '×');
			remove.type = 'button';
			remove.title = 'Remove';
			remove.onclick = () => setAttachments(panel, panel.images.filter((_, j) => j !== i));
			item.append(Object.assign(h('img'), { src }), remove);
			return item;
		}), ...files.map((f, i) => fileChip(f.path || f.name, () => setAttachments(panel, undefined, panel.files.filter((_, j) => j !== i)))));
		sendState(panel);
	}

	async function addFiles(panel, list) {
		list = [...list];
		const images = (await Promise.all(list.filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type)).map(readImage))).filter(Boolean);
		const files = (await Promise.all(list.filter((f) => !f.type.startsWith('image/')).map(readFile))).filter(Boolean);
		if (images.length || files.length) setAttachments(panel, [...panel.images, ...images], [...panel.files, ...files]);
		panel.input.focus();
	}

	const attachPath = (panel, path) => !panel.files.some((f) => f.path === path) && setAttachments(panel, undefined, [...panel.files, { path }]);

	function dropFiles(panel) {
		const { el } = panel;
		const files = (event) => [...(event.dataTransfer?.items || [])].some((i) => i.kind === 'file');
		let depth = 0;
		el.addEventListener('dragenter', (event) => files(event) && (depth++, el.classList.add('dropping')));
		el.addEventListener('dragleave', () => depth && !--depth && el.classList.remove('dropping'));
		el.addEventListener('dragover', (event) => files(event) && event.preventDefault());
		el.addEventListener('drop', (event) => {
			if (!files(event)) return;
			event.preventDefault();
			depth = 0;
			el.classList.remove('dropping');
			addFiles(panel, event.dataTransfer.files);
		});
		panel.input.addEventListener('paste', (event) => {
			const list = [...event.clipboardData.files];
			if (!list.length) return;
			event.preventDefault();
			addFiles(panel, list);
		});
	}

	// The message as sent: the project's files picked become @ mentions (Claude Code reads them in).
	const withMentions = (text, files) => [text, files.filter((f) => f.path).map((f) => `@${f.path}`).join(' ')].filter(Boolean).join('\n\n');

	// @path in a sent message, set apart.
	function mentions(text) {
		return (text || '').split(/((?:^|(?<=\s))@[^\s@]*[./][^\s@]*)/).map((part, i) => (i % 2 ? h('span', 'mention', part) : document.createTextNode(part)));
	}

	// ---- project files ----
	// Listed by the server (git's files, else a walk), fetched when the attach menu or an @ opens and kept a short while.

	function projectFiles(panel) {
		if (panel.fileList && Date.now() - panel.fileList.at < 30000) return panel.fileList.list;
		const list = api(`projects/${panel.port}/files`).catch(() => []).then((paths) => paths.map((path) => {
			const lower = path.toLowerCase();
			const base = lower.replace(/\/$/, '');
			return { path, lower, base: base.slice(base.lastIndexOf('/') + 1) };
		}));
		panel.fileList = { at: Date.now(), list };
		return list;
	}

	// Best matches first: the name starting with the query, then containing it, then the path containing it,
	// then the letters in order; shorter paths first. Folders show only when the query asks for them.
	function rank(list, query, limit = 50) {
		const q = query.toLowerCase();
		if (!q) return list.filter((f) => !f.path.endsWith('/')).sort((a, b) => a.path.length - b.path.length).slice(0, limit);
		const score = (f) => {
			if (f.base.startsWith(q)) return 0;
			if (f.base.includes(q)) return 1;
			if (f.lower.includes(q)) return 2;
			let i = 0;
			for (const c of f.lower) if (c === q[i] && ++i === q.length) return 3;
			return -1;
		};
		const hits = [];
		for (const f of list) {
			const s = score(f);
			if (s >= 0) hits.push([s, f]);
		}
		return hits.sort((a, b) => a[0] - b[0] || a[1].path.length - b[1].path.length).slice(0, limit).map(([, f]) => f);
	}

	function fileRow(f, on) {
		const row = h('div', on ? 'cmd fileopt on' : 'cmd fileopt');
		row.innerHTML = f.path.endsWith('/') ? ICONS.folder : ICONS.file;
		const dir = f.path.replace(/\/$/, '');
		row.append(h('b', '', dir.slice(dir.lastIndexOf('/') + 1) + (f.path.endsWith('/') ? '/' : '')), h('span', 'desc', dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''));
		return row;
	}

	// The attach menu: a search over the project's files, and the computer's files (a file dialog).
	async function attachMenu(panel) {
		const chip = panel.attachButton;
		const open = panel.menu;
		closeMenu(panel);
		if (open?.chip === chip) return;
		const box = h('div', 'pick files');
		const search = Object.assign(h('input'), { type: 'text', placeholder: 'Search the project’s files…', spellcheck: false });
		const results = h('div', 'results');
		const upload = h('button', 'opt upload');
		upload.type = 'button';
		upload.innerHTML = ICONS.upload;
		upload.append(h('span', 'text', 'From the computer…'), h('span', 'hint', 'images, PDF, text'));
		upload.onclick = () => (closeMenu(panel), panel.picker.click());
		box.append(search, results, upload);
		popup(panel, chip, box, 380);
		search.focus();
		let matches = [];
		let pick = 0;
		const pickOne = (f) => (closeMenu(panel), attachPath(panel, f.path), panel.input.focus());
		const show = () => {
			results.replaceChildren(...matches.map((f, i) => {
				const row = fileRow(f, i === pick);
				row.onmousedown = (event) => (event.preventDefault(), pickOne(f));
				return row;
			}));
			if (!matches.length) results.append(h('div', 'none', panel.fileList ? 'No file found.' : '…'));
			results.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
		};
		const list = await projectFiles(panel);
		const update = () => (matches = rank(list, search.value.trim()), (pick = 0), show());
		search.oninput = update;
		search.onkeydown = (event) => {
			const n = matches.length;
			if (n && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) pick = (pick + (event.key === 'ArrowDown' ? 1 : n - 1)) % n, show();
			else if (event.key === 'Enter' && n) pickOne(matches[pick]);
			else return;
			event.preventDefault();
		};
		if (panel.menu?.box !== box) return; // closed while loading
		update();
	}

	// ---- context window ----
	// A ring with the share used; a click shows the breakdown (as /context) and Compact.

	const tokens = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

	function context(panel, c) {
		panel.context = c || null;
		const button = panel.contextButton;
		button.hidden = !c;
		if (!c) return;
		const share = c.max ? Math.min(c.tokens / c.max, 1) : 0;
		const level = !c.max ? 'unknown' : share >= 0.9 ? 'full' : share >= 0.7 ? 'high' : '';
		const r = 6.25;
		const length = 2 * Math.PI * r;
		button.className = `ctx ${level}`;
		button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle class="track" cx="8" cy="8" r="${r}"/><circle class="used" cx="8" cy="8" r="${r}" stroke-dasharray="${(share * length).toFixed(2)} ${length.toFixed(2)}"/></svg>`;
		button.append(h('span', '', c.max ? `${c.percentage ?? Math.round(share * 100)}%` : tokens(c.tokens)));
		button.title = c.max ? `Context: ${tokens(c.tokens)} of ${tokens(c.max)} tokens used` : `Context: ${tokens(c.tokens)} tokens (window known after the next reply)`;
		if (panel.menu?.chip === button) contextMenu(panel, true);
	}

	function contextMenu(panel, refresh) {
		const button = panel.contextButton;
		const c = panel.context;
		const open = panel.menu;
		closeMenu(panel);
		if ((open?.chip === button && !refresh) || !c) return;
		const box = h('div', 'pick right ctxbox');
		const head = h('div', 'head');
		head.append(h('b', '', 'Context window'), h('span', '', c.max ? `${tokens(c.tokens)} / ${tokens(c.max)} · ${c.percentage}%` : `${tokens(c.tokens)} tokens`));
		box.append(head);
		if (c.max && c.categories?.length) {
			const bar = h('div', 'meter');
			const rows = h('div', 'rows');
			for (const cat of c.categories) {
				const color = cat.kind === 'free' ? 'transparent' : cat.kind === 'buffer' ? 'var(--line)' : COLORS[cat.color] || 'var(--muted)';
				const part = h('i');
				part.style.cssText = `flex-grow: ${cat.tokens}; background: ${color}`;
				bar.append(part);
				const row = h('div', `row ${cat.kind}`);
				const dot = h('i', 'dot');
				dot.style.background = cat.kind === 'free' ? 'none' : color;
				row.append(dot, h('span', 'name', cat.name), h('span', 'n', tokens(cat.tokens)));
				rows.append(row);
			}
			box.append(bar, rows);
		}
		const compact = h('button', 'opt compact');
		compact.type = 'button';
		compact.disabled = panel.busy;
		compact.append(h('span', 'text', 'Compact the conversation'), h('span', 'hint', '/compact'));
		compact.onclick = () => (closeMenu(panel), send(panel, { type: 'send', text: '/compact' }));
		box.append(compact);
		popup(panel, button, box, 420);
	}

	// ---- plan usage ----
	// A gauge, tinted when a limit nears; a click shows the plan's limits (as /usage) with their reset times,
	// and the conversation's cost while it runs. Asked again on each opening.

	const when = (iso) => {
		if (!iso) return '';
		const d = new Date(iso);
		const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
		return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
	};
	const level = (percent) => (percent >= 90 ? 'full' : percent >= 70 ? 'high' : '');

	function usage(panel, u) {
		panel.usage = u;
		const top = Math.max(0, ...(u.limits || []).map((l) => l.percent));
		const button = panel.usageButton;
		button.hidden = !u.available && !u.session;
		button.className = `tool usage ${level(top)}`;
		button.title = u.limits?.length ? `Plan usage: ${u.limits.map((l) => `${l.label} ${l.percent}%`).join(', ')}` : 'Usage';
		if (panel.menu?.chip === button) usageMenu(panel, true);
	}

	function usageMenu(panel, refresh) {
		const button = panel.usageButton;
		const u = panel.usage;
		const open = panel.menu;
		closeMenu(panel);
		if (open?.chip === button && !refresh) return;
		if (!refresh) send(panel, { type: 'usage', fresh: true });
		const box = h('div', 'pick right ctxbox usagebox');
		const head = h('div', 'head');
		head.append(h('b', '', 'Plan usage'), h('span', '', u?.plan ? u.plan[0].toUpperCase() + u.plan.slice(1) : ''));
		box.append(head);
		if (!u) box.append(h('div', 'none', '…'));
		else if (!u.available) box.append(h('div', 'none', 'No plan limits for this account.'));
		for (const l of u?.limits || []) {
			const row = h('div', `limit ${level(l.percent)}`);
			const top = h('div', 'top');
			top.append(h('span', 'name', l.label), h('span', 'n', `${l.percent}%`));
			const meter = h('div', 'meter');
			const fill = h('i');
			fill.style.width = `${Math.min(l.percent, 100)}%`;
			meter.append(fill);
			row.append(top, meter, l.resets ? h('div', 'resets', `Resets ${when(l.resets)}`) : '');
			box.append(row);
		}
		if (u?.extra) {
			const money = (n) => (n / 10 ** u.extra.decimals).toLocaleString(undefined, { style: 'currency', currency: u.extra.currency || 'USD' });
			const row = h('div', 'row extra');
			row.append(h('span', 'name', 'Extra usage this month'), h('span', 'n', `${money(u.extra.used || 0)} / ${money(u.extra.limit || 0)}`));
			box.append(row);
		}
		if (u?.session) {
			const s = u.session;
			const sep = h('div', 'sep');
			const row = h('div', 'row');
			row.append(h('span', 'name', 'This conversation'), h('span', 'n', `${s.cost.toLocaleString(undefined, { style: 'currency', currency: 'USD' })} · +${s.added} −${s.removed} lines`));
			box.append(sep, row);
		}
		if (u?.at) box.append(h('div', 'resets updated', `Updated ${new Date(u.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`));
		popup(panel, button, box, 420);
	}

	// Claude Code's theme colours for the /context categories.
	const COLORS = {
		promptBorder: 'oklch(0.62 0.02 260)', inactive: 'oklch(0.7 0.01 260)', claude: 'oklch(0.68 0.15 45)', permission: 'oklch(0.6 0.16 265)',
		planMode: 'oklch(0.6 0.118 184.7)', ide: 'oklch(0.62 0.13 230)', warning: 'oklch(0.75 0.15 75)', success: 'oklch(0.65 0.15 150)',
		error: 'oklch(0.6 0.2 25)', autoAccept: 'oklch(0.585 0.233 292.7)', bashBorder: 'oklch(0.62 0.2 350)', suggestion: 'oklch(0.65 0.13 260)',
		professionalBlue: 'oklch(0.58 0.14 250)', red_FOR_SUBAGENTS_ONLY: 'oklch(0.62 0.2 25)', blue_FOR_SUBAGENTS_ONLY: 'oklch(0.6 0.15 255)',
		green_FOR_SUBAGENTS_ONLY: 'oklch(0.65 0.15 150)', yellow_FOR_SUBAGENTS_ONLY: 'oklch(0.78 0.15 90)', purple_FOR_SUBAGENTS_ONLY: 'oklch(0.6 0.2 300)',
		orange_FOR_SUBAGENTS_ONLY: 'oklch(0.7 0.16 55)', pink_FOR_SUBAGENTS_ONLY: 'oklch(0.68 0.18 350)', cyan_FOR_SUBAGENTS_ONLY: 'oklch(0.7 0.12 200)',
	};

	// ---- slash commands ----

	// Handled by the page: a new conversation and the history.
	const LOCAL = {
		clear: { description: 'New conversation', run: (panel) => send(panel, { type: 'open' }) },
		resume: { description: 'Resume an earlier conversation', run: (panel) => history(panel) },
	};

	function setCommands(panel, list) {
		const local = Object.entries(LOCAL).map(([name, c]) => ({ name, description: c.description, hint: '' }));
		panel.commands = [...local, ...list.filter((c) => !LOCAL[c.name])];
		slashMenu(panel);
	}

	// The @word before the caret, for the file menu.
	const atWord = (input) => (input.value.slice(0, input.selectionStart).match(/(?:^|\s)@([^\s@]*)$/) || [])[1];

	// The menu over the composer while the message is a lone "/word", or the project's files after an @.
	function slashMenu(panel) {
		const at = atWord(panel.input);
		if (at != null) return fileMenu(panel, at);
		panel.suggest = 'command';
		const query = (panel.input.value.match(/^\/(\S*)$/) || [])[1];
		const box = panel.slash;
		if (query == null) return (box.hidden = true, (panel.matches = []));
		const q = query.toLowerCase();
		const starts = panel.commands.filter((c) => c.name.toLowerCase().startsWith(q));
		const has = panel.commands.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(q));
		panel.matches = [...starts, ...has];
		panel.pick = Math.min(panel.pick || 0, Math.max(panel.matches.length - 1, 0));
		box.hidden = !panel.matches.length;
		box.replaceChildren(...panel.matches.map((c, i) => {
			const row = h('div', i === panel.pick ? 'cmd on' : 'cmd');
			row.append(h('b', '', `/${c.name}`), c.hint ? h('span', 'hint', c.hint) : '', h('span', 'desc', c.description));
			row.onmousedown = (event) => {
				event.preventDefault();
				choose(panel, c, false);
			};
			return row;
		}));
		box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
	}

	async function fileMenu(panel, query) {
		panel.suggest = 'file';
		const list = await projectFiles(panel);
		if (atWord(panel.input) !== query) return; // typed on meanwhile
		const box = panel.slash;
		panel.matches = rank(list, query, 30);
		panel.pick = Math.min(panel.pick || 0, Math.max(panel.matches.length - 1, 0));
		box.hidden = !panel.matches.length;
		box.replaceChildren(...panel.matches.map((f, i) => {
			const row = fileRow(f, i === panel.pick);
			row.onmousedown = (event) => (event.preventDefault(), chooseFile(panel, f));
			return row;
		}));
		box.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
	}

	// Puts the file in place of the @word; a folder stays open to go on into it.
	function chooseFile(panel, file) {
		const { input } = panel;
		const end = input.selectionStart;
		const start = input.value.lastIndexOf('@', end - 1);
		const insert = `@${file.path}${file.path.endsWith('/') ? '' : ' '}`;
		input.value = input.value.slice(0, start) + insert + input.value.slice(end);
		input.selectionStart = input.selectionEnd = start + insert.length;
		panel.pick = 0;
		input.dispatchEvent(new Event('input'));
		input.focus();
	}

	// Picks a command: completes it, or sends it right away when it takes no argument (Enter).
	function choose(panel, command, run) {
		panel.input.value = `/${command.name} `;
		panel.pick = 0;
		if (run && !command.hint) return panel.el.querySelector('form').requestSubmit();
		panel.input.dispatchEvent(new Event('input'));
		panel.input.focus();
	}

	function slashKeys(panel, event) {
		if (panel.slash.hidden) return false;
		const n = panel.matches.length;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') panel.pick = (panel.pick + (event.key === 'ArrowDown' ? 1 : n - 1)) % n;
		else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
			event.preventDefault();
			if (panel.suggest === 'file') chooseFile(panel, panel.matches[panel.pick]);
			else choose(panel, panel.matches[panel.pick], event.key === 'Enter');
			return true;
		}
		else if (event.key === 'Escape') panel.slash.hidden = true;
		else return false;
		event.preventDefault();
		if (!panel.slash.hidden) slashMenu(panel);
		return true;
	}

	// ---- panel ----

	function connect(port) {
		const panel = panels[port];
		if (!panel) return;
		const socket = new WebSocket(`ws://${location.host}/claude/${port}`);
		panel.socket = socket;
		socket.onmessage = (event) => render(panel, JSON.parse(event.data));
		socket.onclose = (event) => {
			if (panel.socket !== socket || panels[port] !== panel) return;
			panel.socket = null;
			if (event.code !== 4000) setTimeout(() => connect(port), 1500); // server restarting
		};
	}

	// A panel beside a board, or the home's general chat (port 'home') in the given box.
	function create(port, box) {
		const project = box ? { dir: '', place: 'General' } : projects.find((p) => String(p.port) === port);
		const el = document.createElement('aside');
		el.className = box ? 'claude general' : 'claude';
		el.innerHTML = `
			<div class="grip" title="Drag to resize"></div>
			<header><span class="spark">✻</span><b>Claude</b><span class="where"></span>
				<button data-act="history" title="Earlier conversations"><svg viewBox="0 0 16 16"><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.8v2.4h2.4M8 5v3.2l2.2 1.4"/></svg></button>
				<button data-act="new" title="New conversation"><svg viewBox="0 0 16 16"><path d="M8 3.5v9M3.5 8h9"/></svg></button>
				<button data-act="terminal" title="Open this conversation in Terminal">↗</button>
				<button data-act="hide" title="Hide (Ctrl+\`), Claude keeps going">×</button></header>
			<div class="history" hidden></div>
			<div class="log"><div class="typing" hidden><span class="spark">✻</span><span>Claude is working…</span></div></div>
			<form class="composer">
				<div class="slash" hidden></div>
				<div class="shots" hidden></div>
				<textarea rows="1" placeholder="Message Claude…  / for commands, @ for files" title="↵ send, ⇧↵ new line, Esc stop"></textarea>
				<div class="bar"><button type="button" class="tool attach" title="Add files to the message (or type @)">${ICONS.attach}</button><button type="button" class="chip mode"></button><span class="fill"></span><button type="button" class="tool usage" title="Usage">${ICONS.usage}</button><button type="button" class="ctx" hidden></button><button type="button" class="chip model" hidden></button><button class="send idle"></button></div>
				<input type="file" multiple hidden>
			</form>`;
		el.querySelector('.where').textContent = box ? 'General conversation' : `· ${project?.place || ''}`;
		(box || frames[port]).append(el);

		const panel = (panels[port] = {
			el, port, images: [], files: [], context: null, shots: el.querySelector('.composer .shots'), dir: project?.dir || '', place: project?.place || '', tools: {}, busy: false, commands: [], matches: [], pick: 0, models: [], choice: 'default',
			log: el.querySelector('.log'), typing: el.querySelector('.typing'), input: el.querySelector('textarea'),
			slash: el.querySelector('.slash'), sendButton: el.querySelector('.send'), modelChip: el.querySelector('.model'), modeChip: el.querySelector('.mode'),
			attachButton: el.querySelector('.attach'), contextButton: el.querySelector('.ctx'), usageButton: el.querySelector('.usage'), picker: el.querySelector('input[type=file]'),
		});
		openLinks(panel);
		follow(panel);
		dropFiles(panel);
		panel.attachButton.onclick = () => attachMenu(panel);
		panel.contextButton.onclick = () => contextMenu(panel);
		panel.usageButton.onclick = () => usageMenu(panel);
		panel.picker.onchange = () => (addFiles(panel, panel.picker.files), (panel.picker.value = ''));
		const { input } = panel;
		const grow = () => {
			input.style.height = 'auto';
			input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
			sendState(panel);
		};
		input.oninput = () => {
			grow();
			slashMenu(panel);
		};
		input.onblur = () => (panel.slash.hidden = true);
		input.onkeydown = (event) => {
			if (slashKeys(panel, event)) return;
			if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
				event.preventDefault();
				el.querySelector('form').requestSubmit();
			}
			if (event.key === 'Escape' && panel.busy) send(panel, { type: 'stop' });
		};
		el.querySelector('form').onsubmit = (event) => {
			event.preventDefault();
			const text = input.value.trim();
			const attached = panel.images.length || panel.files.length;
			if (!text && !attached) return panel.busy && send(panel, { type: 'stop' });
			const local = !attached && LOCAL[(text.match(/^\/(\S+)$/) || [])[1]];
			if (local) local.run(panel);
			else send(panel, { type: 'send', text: withMentions(text, panel.files), images: panel.images, files: panel.files.filter((f) => !f.path) });
			setAttachments(panel, [], []);
			input.value = '';
			grow();
			slashMenu(panel);
		};
		panel.modeChip.onclick = () => menu(panel, panel.modeChip,
			ORDER.map((mode) => ({ value: mode, mode, icon: ICONS[mode], label: MODES[mode], hint: HINTS[mode] })),
			panel.mode, (mode) => send(panel, { type: 'mode', mode }));
		panel.modelChip.onclick = () => menu(panel, panel.modelChip,
			panel.models.map((m) => ({ value: m.value, label: m.name, hint: m.description })),
			panel.choice, (model) => send(panel, { type: 'model', model }));

		el.querySelector('[data-act=terminal]').onclick = () => api(`projects/${port}/terminal`, 'POST');
		el.querySelector('[data-act=hide]').onclick = () => toggle(port, false);
		el.querySelector('[data-act=new]').onclick = () => {
			send(panel, { type: 'open' });
			input.focus();
		};
		el.querySelector('[data-act=history]').onclick = () => history(panel);
		if (box) el.querySelector('.grip').remove(), el.querySelector('[data-act=hide]').remove();
		else resizable(el.querySelector('.grip'));
		connect(port);
	}

	async function history(panel) {
		const box = panel.el.querySelector('.history');
		if (!box.hidden) return (box.hidden = true);
		box.replaceChildren(h('div', 'none', '…'));
		box.hidden = false;
		sessions(panel, box, await api(`projects/${panel.port}/sessions`));
	}

	const SESSION_ICONS = {
		archive: '<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9h3"/></svg>',
		unarchive: '<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M8 12V8.5M6.5 10 8 8.5 9.5 10"/></svg>',
		delete: '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4"/></svg>',
	};

	// The earlier conversations, the archived ones folded at the end; each can be archived or deleted.
	function sessions(panel, box, list, showArchived = false) {
		const active = list.filter((s) => !s.archived);
		const archived = list.filter((s) => s.archived);
		const manage = async (s, op) => sessions(panel, box, await api(`projects/${panel.port}/sessions`, 'POST', { id: s.id, op }), showArchived);
		const row = (s) => {
			const item = h('div', 'item');
			item.append(h('span', 'title', s.title), h('span', 'when', new Date(s.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })));
			for (const [op, title] of [s.archived ? ['unarchive', 'Unarchive'] : ['archive', 'Archive'], ['delete', 'Delete']]) {
				const button = h('button', `act ${op}`);
				button.title = title;
				button.innerHTML = SESSION_ICONS[op];
				button.onclick = (event) => {
					event.stopPropagation();
					if (op === 'delete' && !confirm(`Delete “${s.title}”? Its transcript and files are removed for good.`)) return;
					manage(s, op);
				};
				item.append(button);
			}
			item.onclick = () => {
				box.hidden = true;
				send(panel, { type: 'open', sessionId: s.id });
			};
			return item;
		};
		box.replaceChildren(...(active.length ? active.map(row) : [h('div', 'none', 'No conversations.')]));
		if (!archived.length) return;
		const toggle = h('button', 'more', `${showArchived ? 'Hide' : 'Show'} archived (${archived.length})`);
		toggle.onclick = () => sessions(panel, box, list, !showArchived);
		box.append(toggle, ...(showArchived ? archived.map(row) : []));
	}

	function resizable(grip) {
		grip.onpointerdown = (event) => {
			grip.setPointerCapture(event.pointerId);
			document.body.classList.add('resizing');
			const right = grip.parentElement.parentElement.getBoundingClientRect().right;
			grip.onpointermove = (move) => {
				const px = Math.round(Math.min(Math.max(right - move.clientX, 320), window.innerWidth - 360));
				setWidth(px);
				store('claudeWidth', px);
			};
			grip.onpointerup = () => {
				grip.onpointermove = null;
				document.body.classList.remove('resizing');
			};
		};
	}

	// Shows or hides the panel of a board (force: true or false), connecting on first show.
	function toggle(port, force) {
		if (!port || !frames[port]) return;
		const show = force ?? !visible(port);
		if (show && !panels[port]) create(port);
		if (panels[port]) panels[port].el.hidden = !show;
		show ? shown.add(port) : shown.delete(port);
		store('claude', [...shown]);
		if (show) requestAnimationFrame(() => panels[port].input.focus());
		highlight();
	}

	const visible = (port) => Boolean(panels[port] && !panels[port].el.hidden);

	// The board's tab is closed: Claude stops (the conversation is kept and reopened next time).
	function stop(port) {
		const panel = panels[port];
		if (panel) {
			delete panels[port];
			panel.socket?.close();
		}
		api(`projects/${port}/claude`, 'DELETE');
		shown.delete(port);
		store('claude', [...shown]);
	}

	// The home's general chat, created once.
	const general = (box) => panels.home || create('home', box);

	return { general, toggle, visible, stop, wasShown: (port) => shown.has(port) };
})();

Claude.general($('#general'));
