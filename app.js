'use strict';
/* Hybrid 2B on-device web app: Chat / Work modes over the parallel_ssd WebGPU engine. */
const E = HybridEngine;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONS = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  panel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  chevD: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><path d="M6 9l6 6 6-6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="15" height="15"><path d="M9 6l6 6-6 6"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.01a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51h.01a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.01a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>',
  attach: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.4 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l8.57-8.57A4 4 0 1118 8.84l-8.59 8.57a2 2 0 01-2.83-2.83l8.49-8.48"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.5 15"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="17" height="17"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>',
  brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 014 4c2.5.5 4 2.7 4 5a5 5 0 01-2 4 5 5 0 01-6 5z"/><path d="M12 2a4 4 0 00-4 4C5.5 6.5 4 8.7 4 11a5 5 0 002 4 5 5 0 006 5z"/><path d="M12 2v20"/></svg>',
  wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 00-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 006-6L14 13l-3-3 3.7-3.7z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" width="17" height="17"><path d="M20 6L9 17l-5-5"/></svg>',
};

/* ---------------- markdown (small, safe) ---------------- */
function renderInline(s) {
  s = esc(s);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s;
}
function renderMarkdown(text) {
  const blocks = [];
  const fenceRe = /```(\w*)\n?([\s\S]*?)(?:```|$)/g;
  let last = 0, m;
  const pushText = t => { if (t.trim()) blocks.push({ type: 'text', t }); };
  while ((m = fenceRe.exec(text)) !== null) {
    pushText(text.slice(last, m.index));
    blocks.push({ type: 'code', lang: m[1] || 'code', t: m[2].replace(/\n$/, '') });
    last = fenceRe.lastIndex;
  }
  pushText(text.slice(last));
  return blocks.map(b => {
    if (b.type === 'code')
      return `<pre><div class="code-head"><span>${esc(b.lang)}</span><button data-copy-code>${ICONS.copy} Copy</button></div><code>${esc(b.t)}</code></pre>`;
    const lines = b.t.split('\n');
    let html = '', i = 0, list = null;
    const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        closeList();
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        html += '<table><thead><tr>' + cells(line).map(c => `<th>${renderInline(c)}</th>`).join('') + '</tr></thead><tbody>';
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          html += '<tr>' + cells(lines[i]).map(c => `<td>${renderInline(c)}</td>`).join('') + '</tr>'; i++;
        }
        html += '</tbody></table>';
        continue;
      }
      const h = line.match(/^(#{1,4})\s+(.*)/);
      if (h) { closeList(); html += `<h${h[1].length}>${renderInline(h[2])}</h${h[1].length}>`; i++; continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); html += '<hr>'; i++; continue; }
      if (/^\s*>\s?/.test(line)) {
        closeList(); const q = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
        html += `<blockquote>${renderInline(q.join(' '))}</blockquote>`; continue;
      }
      const ul = line.match(/^\s*[-*+]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/);
      if (ul || ol) {
        const kind = ul ? 'ul' : 'ol';
        if (list !== kind) { closeList(); list = kind; html += `<${kind}>`; }
        html += `<li>${renderInline((ul || ol)[1])}</li>`; i++; continue;
      }
      closeList();
      if (!line.trim()) { i++; continue; }
      const para = [line]; i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*[-*+]\s|\s*\d+[.)]\s|\s*>|\s*\|)/.test(lines[i]))
        para.push(lines[i++]);
      html += `<p>${renderInline(para.join('\n')).replace(/\n/g, '<br>')}</p>`;
    }
    closeList();
    return html;
  }).join('');
}

/* ---------------- state ---------------- */
const DEFAULT_SETTINGS = {
  theme: 'system', template: 'llama', identity: true, customSystem: '',
  reasoningChat: 'medium', reasoningWork: 'high',
  budgetForcing: true, budgetMedium: 512, budgetHigh: 1536,
  temperature: 0.25, topP: 0.95, topK: 40, repetitionPenalty: 1.05,
  maxTokensChat: 1024, maxTokensWork: 4096, seed: -1,
  ctxLen: 4096, toolApproval: 'auto', maxToolRounds: 8, precision: 'auto', showPrompt: false,
};
let settings = Object.assign({}, DEFAULT_SETTINGS);
try { Object.assign(settings, JSON.parse(localStorage.getItem('hybrid2b.settings') || '{}')); } catch (e) {}
if (settings._samplingV !== 2) { settings.temperature = 0.25; settings.topP = 0.95; settings._samplingV = 2; }
let conversations = [];
try { conversations = JSON.parse(localStorage.getItem('hybrid2b.convs') || '[]'); } catch (e) {}
let activeConvId = null;
let draftMode = 'chat';
let engine = null, engineFileName = '', generating = false, stopRequested = false;
let session = null; // {convId, systemKey, needsEot, tokenCount}
let pendingAttachments = [];
const pendingApprovals = new Map();
const IDENTITY_PROMPT = 'You are a helpful, honest, and reliable AI assistant and agent. ' +
  'You can answer questions, reason step by step, write and debug code, and use tools when provided. ' +
  'You are not a human: you do not have a personal biography, age, physical body, feelings, ' +
  'military service history, medical license, or memories from past lives or separate chats. ' +
  'Never invent human identities or pretend to have lived experiences.';
const TOOL_SYSTEM_PREFIX = 'You have access to the following functions. To call a function, respond with a JSON ' +
  'object of the form {"name": function name, "parameters": dictionary of argument name ' +
  'and its value}. For several independent calls, respond with a JSON array of such ' +
  'objects. If no function is needed, answer normally.\n\n';
const TOOLS = [
  { name: 'run_javascript', description: 'Execute JavaScript in a sandboxed worker and return console output and the return value. Use for calculations, data processing, and verifying code.',
    parameters: { type: 'object', properties: { code: { type: 'string', description: 'JavaScript code. Use return to produce a value.' } }, required: ['code'] } },
  { name: 'list_files', description: 'List files in the workspace.',
    parameters: { type: 'object', properties: {} } },
  { name: 'read_file', description: 'Read a text file from the workspace.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'write_file', description: 'Create or overwrite a text file in the workspace. The user can download it.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
  { name: 'current_datetime', description: 'Get the current local date and time.',
    parameters: { type: 'object', properties: {} } },
];
function saveSettings() { try { localStorage.setItem('hybrid2b.settings', JSON.stringify(settings)); } catch (e) {} }
function saveConvs() {
  try { localStorage.setItem('hybrid2b.convs', JSON.stringify(conversations)); }
  catch (e) {
    try {
      const slim = conversations.map(c => Object.assign({}, c, { files: [] }));
      localStorage.setItem('hybrid2b.convs', JSON.stringify(slim));
    } catch (e2) {}
  }
}
function activeConv() { return conversations.find(c => c.id === activeConvId) || null; }
function currentMode() { const c = activeConv(); return c ? c.mode : draftMode; }
function currentReasoning() {
  const c = activeConv();
  if (c) return c.reasoning;
  return draftMode === 'work' ? settings.reasoningWork : settings.reasoningChat;
}
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function resolvedPrecision() {
  if (settings.precision === 'q8' || settings.precision === 'q4') return settings.precision;
  return IS_IOS ? 'q4' : 'q8';
}
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && navigator.wakeLock && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}
function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}

/* ---------------- rendering ---------------- */
function applyTheme() {
  const dark = settings.theme === 'dark' ||
    (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn').innerHTML = dark ? ICONS.sun : ICONS.moon;
}
function renderSidebar() {
  const list = $('#convList');
  const now = Date.now(), day = 86400000;
  const groups = [['Today', c => now - c.updated < day],
                  ['Previous 7 days', c => now - c.updated < 7 * day],
                  ['Older', () => true]];
  const used = new Set();
  let html = '';
  const sorted = conversations.slice().sort((a, b) => b.updated - a.updated);
  for (const [label, pred] of groups) {
    const items = sorted.filter(c => !used.has(c.id) && pred(c));
    items.forEach(c => used.add(c.id));
    if (!items.length) continue;
    html += `<div class="conv-group">${label}</div>`;
    for (const c of items) {
      html += `<div class="conv-item ${c.id === activeConvId ? 'active' : ''}" data-conv="${c.id}">
        <span class="mode-badge ${c.mode}">${c.mode === 'work' ? 'Work' : 'Chat'}</span>
        <span class="conv-title">${esc(c.title || 'New chat')}</span>
        <button class="conv-del" data-del-conv="${c.id}" title="Delete">${ICONS.trash}</button></div>`;
    }
  }
  list.innerHTML = html || '<div class="ws-empty">No chats yet.</div>';
}
const SUGGESTIONS = {
  chat: ['Explain quantum computing simply', 'Recommend a dinner menu for tonight', 'Rewrite this sentence more naturally: "The meeting is tomorrow"', 'Tell me an interesting science fact'],
  work: ['Compute the 30th Fibonacci number with code', 'Read the attached file and summarize it', 'Make a table comparing 3 sorting algorithms', 'Solve x²-5x+6=0 and verify the answer'],
};
function renderEmpty() {
  const conv = activeConv();
  const empty = !conv || conv.messages.length === 0;
  $('#emptyState').style.display = empty ? 'block' : 'none';
  $('#thread').style.display = empty ? 'none' : 'flex';
  if (!empty) return;
  const mode = currentMode();
  if (renderEmpty._mode === mode && $('#emptyState').innerHTML) return;
  renderEmpty._mode = mode;
  $('#emptyState').innerHTML = `
    <h1>${mode === 'work' ? 'What should we work on?' : 'How can I help?'}</h1>
    <p>${mode === 'work'
      ? 'In Work mode the model uses tools (JavaScript execution, file read/write) for intensive tasks.'
      : 'The 2.03B Parallel Hybrid model runs directly on this device.'}
      ${engine ? '' : '<br>Load a GGUF model file first.'}</p>
    <div class="chips">${SUGGESTIONS[mode].map(s => `<button class="chip" data-suggest="${esc(s)}">${esc(s)}</button>`).join('')}</div>`;
}
function toolCardHtml(part, msgIdx, partIdx) {
  const status = part.status === 'running' ? '<span class="spin"></span> Running'
    : part.status === 'waiting' ? 'Awaiting approval'
    : part.status === 'error' ? 'Error' : 'Done';
  return `<div class="tool-card ${part.open ? 'open' : ''}" data-tool-card="${msgIdx}:${partIdx}">
    <button class="tool-head" data-tool-toggle="${msgIdx}:${partIdx}">
      ${ICONS.wrench}<span class="tname">${esc(part.name)}</span>
      <span class="tstatus">${status}${ICONS.chevD}</span></button>
    <div class="tool-body">
      <div class="tlabel">Arguments</div><pre>${esc(JSON.stringify(part.args, null, 2))}</pre>
      ${part.result !== undefined ? `<div class="tlabel">Result</div><pre>${esc(String(part.result).slice(0, 4000))}</pre>` : ''}
      ${part.status === 'waiting' ? `<div class="tool-approve">
        <button class="btn primary" data-approve="${part.approvalId}">Approve</button>
        <button class="btn" data-reject="${part.approvalId}">Reject</button></div>` : ''}
    </div></div>`;
}

function splitThinking(text, reasoning, streaming) {
  // 학습 포맷: 풀이 + "\n\nAnswer: X" → thinking 블록과 최종 답 분리
  const m = text.match(/\n\nAnswer:\s*/g);
  if (m && m.length) {
    const idx = text.lastIndexOf(m[m.length - 1]);
    const think = text.slice(0, idx).trim();
    const answer = text.slice(idx + m[m.length - 1].length).trim();
    if (think) return { think, answer };
    return { think: '', answer: text.replace(/^Answer:\s*/, '') };
  }
  if (streaming && (reasoning === 'medium' || reasoning === 'high') && text.trim())
    return { think: text, answer: '' };
  return { think: '', answer: text };
}
// 답이 추론을 참조해야만 이해되는 짧은 확인 문장인지 판정 (예: "This confirms that...")
// 이런 답은 접힌 Reasoning 없이는 맥락이 없으므로, 생성 직후 한 번 다시 쓰게 한다.
function isReferentialAnswer(text) {
  const t = (text || '').trim();
  if (!t || t.length > 240) return false;
  return /^(this|that|it|these|those)\s+(confirms?|shows?|means?|proves?|demonstrates?|indicates?|implies?|gives?|yields?|verifies?)\b/i.test(t)
    || /^(therefore|thus|hence|consequently|so)[,\s]/i.test(t)
    || /^(따라서|그러므로|이는|이것은|그\s*결과)/.test(t);
}
function thinkingHtml(think, streaming, hasAnswer) {
  const label = streaming && !hasAnswer ? 'Thinking…' : 'Reasoning';
  const collapsed = hasAnswer && !streaming ? ' collapsed' : '';
  return `<div class="thinking${collapsed}">
    <button class="thinking-head" data-think-toggle>${ICONS.brain}<span class="${streaming && !hasAnswer ? 'shimmer' : ''}">${label}</span>${ICONS.chevD}</button>
    <div class="thinking-body"><div class="thinking-inner md">${renderMarkdown(think)}</div></div></div>`;
}
const _enteredMsgs = new WeakSet();
function enterCls(msg) {
  if (_enteredMsgs.has(msg)) return '';
  _enteredMsgs.add(msg);
  return ' enter';
}
function messageHtml(msg, idx) {
  if (msg.role === 'user') {
    return `<div class="msg user${enterCls(msg)}" data-msg="${idx}">
      <div class="user-bubble">${esc(msg.content)}</div>
      <div class="msg-actions">
        <button data-act="copy" data-idx="${idx}" title="Copy">${ICONS.copy}</button>
        <button data-act="edit" data-idx="${idx}" title="Edit">${ICONS.edit}</button>
      </div></div>`;
  }
  const parts = msg.parts || [{ type: 'text', text: msg.content || '' }];
  let body = '';
  parts.forEach((p, pi) => {
    if (p.type === 'thinking' && p.text) {
      const hasAnswer = parts.some(q => q.type === 'answer' && q.text);
      if (!hasAnswer && !msg.streaming) {
        // finished without an answer channel: separate at render time too
        const paras = p.text.trim().split(/\n\s*\n/);
        if (p.text.length > 400 && paras.length > 1) {
          const ans = paras.pop().trim();
          body += thinkingHtml(paras.join('\n\n').trim(), false, true);
          body += `<div class="md">${renderMarkdown(ans)}</div>`;
        } else {
          body += `<div class="md">${renderMarkdown(p.text.trim())}</div>`;
        }
      } else {
        const ansLen = parts.filter(q=>q.type==='answer').reduce((a,q)=>a+q.text.length,0);
        body += thinkingHtml(p.text, msg.streaming, hasAnswer && ansLen > 120);
      }
    }
    else if ((p.type === 'answer' || p.type === 'text') && p.text) {
      if (p.type === 'answer') body += `<div class="md">${renderMarkdown(p.text)}</div>`;
      else {
        const { think, answer } = splitThinking(p.text, msg.reasoning, msg.streaming);
        if (think) body += thinkingHtml(think, msg.streaming, !!answer);
        if (answer) body += `<div class="md">${renderMarkdown(answer)}</div>`;
      }
    }
    else if (p.type === 'tool') body += toolCardHtml(p, idx, pi);
  });
  if (msg.streaming && !body) body = '<div class="typing"><span></span><span></span><span></span></div>';
  else if (msg.streaming) body += '<span class="cursor"></span>';
  const meta = msg.meta ? `<div class="msg-meta">${esc(msg.meta)}</div>` : '';
  const dbg = (settings.showPrompt && msg.debugPrompt)
    ? `<details class="dbg-prompt"><summary>system prompt</summary><pre>${esc(msg.debugPrompt)}</pre></details>` : '';
  return `<div class="msg assistant${enterCls(msg)}${msg.streaming ? ' streaming' : ''}" data-msg="${idx}">
    <div class="avatar">H</div>
    <div class="assistant-body">${dbg}${body}${meta}
      <div class="msg-actions">
        <button data-act="copy" data-idx="${idx}" title="Copy">${ICONS.copy}</button>
        <button data-act="regen" data-idx="${idx}" title="Regenerate">${ICONS.refresh}</button>
      </div></div></div>`;
}
document.addEventListener('click', e => {
  const head = e.target.closest('[data-think-toggle]');
  if (head) head.parentElement.classList.toggle('collapsed');
});
function renderThread(scroll = true) {
  const conv = activeConv();
  renderEmpty();
  if (!conv) { $('#thread').innerHTML = ''; return; }
  $('#thread').innerHTML = conv.messages.map(messageHtml).join('');
  if (scroll) scrollToBottom(true);
}
let stickBottom = true;
function scrollToBottom(force) {
  const w = $('#threadWrap');
  if (force || stickBottom) w.scrollTop = w.scrollHeight;
}
function updateAssistantDom(idx) {
  const conv = activeConv(); if (!conv) return;
  const el = document.querySelector(`[data-msg="${idx}"]`);
  if (!el) { renderThread(false); return; }
  const tmp = document.createElement('div');
  tmp.innerHTML = messageHtml(conv.messages[idx], idx);
  el.replaceWith(tmp.firstElementChild);
  scrollToBottom(false);
}
function renderMode() {
  const mode = currentMode();
  $('#modeChat').classList.toggle('active', mode === 'chat');
  $('#modeToggle').dataset.mode = mode;
  $('#modeWork').classList.toggle('active', mode === 'work');
  $('#workspaceBtn').style.display = mode === 'work' ? '' : 'none';
  $('#toolsPill').style.display = mode === 'work' ? '' : 'none';
  $('#toolsPill').innerHTML = `${ICONS.wrench} Tools (${TOOLS.length})`;
  $('#input').placeholder = mode === 'work' ? 'Describe the task (tools available)' : 'Ask anything';
  if (mode !== 'work') $('#workspacePanel').classList.remove('show');
  renderReasoningPill();
  renderWorkspace();
}
const REASONING_INFO = {
  off: ['off', 'Answers as plain chat with no reasoning instruction.'],
  low: ['low', 'Answer only, no solution. "Answer: X" format.'],
  medium: ['medium', 'Short solution, then the answer.'],
  high: ['high', 'Long solution, then the answer.'],
};
function renderReasoningPill() {
  const r = currentReasoning();
  $('#reasoningPill').innerHTML = `${ICONS.brain} Reasoning <span class="pill-val">${REASONING_INFO[r][0]}</span>${ICONS.chevD}`;
}
function renderReasoningMenu() {
  const cur = currentReasoning();
  $('#reasoningMenu').innerHTML =
    '<div style="padding:8px 11px 4px;font-size:12px;color:var(--muted)">Reasoning effort — first system line "Reasoning: …" convention</div>' +
    Object.entries(REASONING_INFO).map(([k, [label, desc]]) =>
      `<button class="pop-item ${k === cur ? 'selected' : ''}" data-reasoning="${k}">
        <span><span class="pi-title">${label}</span><span class="pi-desc" style="display:block">${desc}</span></span>
        <span class="check">${ICONS.check}</span></button>`).join('');
}
function renderWorkspace() {
  const conv = activeConv();
  const files = conv ? (conv.files || []) : [];
  $('#fileList').innerHTML = files.map((f, i) =>
    `<div class="file-item">${ICONS.file}<span class="fname" title="${esc(f.name)}">${esc(f.name)}</span>
     <span class="fsize">${fmtBytes(new Blob([f.content]).size)}</span>
     <button data-dl-file="${i}" title="Download">${ICONS.download}</button>
     <button data-del-file="${i}" title="Delete">${ICONS.trash}</button></div>`).join('');
  $('#wsEmpty').style.display = files.length ? 'none' : 'block';
  $('#wsFoot').textContent = engine
    ? `Context ${session && session.convId === activeConvId ? engine.pos : 0} / ${engine.ctxLen} tokens · ${engine.meta.stage} step ${engine.meta.step}`
    : 'No model loaded.';
}
function renderModelState() {
  const dot = $('#modelDot');
  if (engine) {
    dot.className = 'dot ok';
    $('#modelCardName').textContent = engine.meta.name;
    $('#modelCardSub').textContent =
      `${engine.meta.stage} · step ${engine.meta.step} · ${engine.quantMode === 'q4' ? '4-bit (iPhone)' : 'INT8 Q8_0'} · GPU ${fmtBytes(engine.memBytes)}`;
    $('#modelCardBtn').textContent = 'Replace / unload model';
    $('#modelCardBtn').classList.add('secondary');
    $('#modelBtnName').textContent = 'Hybrid 2B';
    $('#modelBtnSub').textContent = `${engine.meta.stage} ${engine.meta.step}`;
  } else {
    dot.className = 'dot';
    $('#modelCardName').textContent = 'No model';
    $('#modelCardSub').textContent = 'Load a GGUF Q8_0 file to run inference on this device.';
    $('#modelCardBtn').textContent = 'Load model';
    $('#modelCardBtn').classList.remove('secondary');
    $('#modelBtnSub').textContent = 'No model';
  }
  renderWorkspace();
}
function setStatus(text, frac) {
  const line = $('#statusLine');
  if (!text) { line.classList.remove('show'); return; }
  line.classList.add('show');
  $('#statusText').textContent = text;
  $('#statusBar').style.width = frac !== undefined ? Math.round(frac * 100) + '%' : '0%';
  $('#statusPct').textContent = frac !== undefined ? Math.round(frac * 100) + '%' : '';
}
function renderAttachments() {
  $('#attachList').innerHTML = pendingAttachments.map((a, i) =>
    `<span class="attach-chip">${ICONS.file}${esc(a.name)}<button data-del-attach="${i}">${ICONS.x}</button></span>`).join('');
}

/* ---------------- settings drawer ---------------- */
function switchHtml(key) {
  return `<label class="switch"><input type="checkbox" data-set-bool="${key}" ${settings[key] ? 'checked' : ''}><span class="track"></span></label>`;
}
function sliderHtml(key, label, min, max, step) {
  return `<div class="slider-row"><div class="sl-head"><span>${label}</span>
    <span class="sl-val" id="slv-${key}">${settings[key]}</span></div>
    <input type="range" data-set-num="${key}" min="${min}" max="${max}" step="${step}" value="${settings[key]}"></div>`;
}
function renderSettings() {
  const b = $('#settingsBody');
  b.innerHTML = `
  <div class="set-sec">Reasoning effort</div>
  <div class="set-row"><div>Chat default<div class="set-desc">First system line "Reasoning: low|medium|high" — pretraining Phase 3 convention</div></div></div>
  <div class="seg" data-seg="reasoningChat">${['off','low','medium','high'].map(k =>
    `<button data-seg-val="${k}" class="${settings.reasoningChat === k ? 'active' : ''}">${REASONING_INFO[k][0]}</button>`).join('')}</div>
  <div class="set-row"><div>Work default</div></div>
  <div class="seg" data-seg="reasoningWork">${['off','low','medium','high'].map(k =>
    `<button data-seg-val="${k}" class="${settings.reasoningWork === k ? 'active' : ''}">${REASONING_INFO[k][0]}</button>`).join('')}</div>
  <div class="set-row"><div>Budget forcing<div class="set-desc">When the reasoning token budget is exceeded, force-inject "\\n\\nAnswer:" to switch to the answer</div></div>${switchHtml('budgetForcing')}</div>
  ${sliderHtml('budgetMedium', 'medium budget (tokens)', 64, 2048, 64)}
  ${sliderHtml('budgetHigh', 'high budget (tokens)', 128, 4096, 128)}
  <div class="set-sec">Prompt</div>
  <div class="set-row"><div>Chat template<div class="set-desc">Plain-text template recommended for base (pretraining) checkpoints</div></div>
    <select data-set-str="template">
      <option value="llama" ${settings.template === 'llama' ? 'selected' : ''}>Llama headers (SFT)</option>
      <option value="plain" ${settings.template === 'plain' ? 'selected' : ''}>Chat (User/Assistant)</option>
      <option value="qa" ${settings.template === 'qa' ? 'selected' : ''}>Q/A</option>
    </select></div>
  <div class="set-row"><div>Identity system prompt<div class="set-desc">Inject the SFT DEFAULT_SYSTEM_PROMPT</div></div>${switchHtml('identity')}</div>
  <div class="slider-row"><div class="sl-head"><span>Extra system prompt</span></div>
    <textarea class="set-text" data-set-str="customSystem" placeholder="e.g. Answer in English only.">${esc(settings.customSystem)}</textarea></div>
  <div class="set-sec">Sampling</div>
  ${sliderHtml('temperature', 'Temperature (0 = greedy)', 0, 1.5, 0.05)}
  ${sliderHtml('topP', 'Top-p', 0.1, 1, 0.05)}
  ${sliderHtml('topK', 'Top-k', 0, 200, 1)}
  ${sliderHtml('repetitionPenalty', 'Repetition penalty', 1, 1.5, 0.01)}
  ${sliderHtml('maxTokensChat', 'Chat max tokens', 128, 4096, 128)}
  ${sliderHtml('maxTokensWork', 'Work max tokens', 256, 8192, 256)}
  <div class="set-row"><div>Seed<div class="set-desc">-1 = random each time</div></div>
    <input type="number" data-set-num="seed" value="${settings.seed}" style="width:90px"></div>
  <div class="set-sec">Work tools</div>
  <div class="set-row"><div>Tool execution approval</div>
    <select data-set-str="toolApproval">
      <option value="auto" ${settings.toolApproval === 'auto' ? 'selected' : ''}>Run automatically</option>
      <option value="ask" ${settings.toolApproval === 'ask' ? 'selected' : ''}>Ask every time</option>
    </select></div>
  ${sliderHtml('maxToolRounds', 'Max tool rounds', 1, 20, 1)}
  <div class="set-sec">Model / context</div>
  <div class="set-row"><div>Precision<div class="set-desc">Auto = 4-bit conversion on iPhone, INT8 elsewhere. Applies on next load</div></div></div>
  <div class="seg" data-seg="precision">${[['auto','Auto'],['q8','INT8'],['q4','4-bit']].map(([k, l]) =>
    `<button data-seg-val="${k}" class="${settings.precision === k ? 'active' : ''}">${l}</button>`).join('')}</div>
  <div class="set-row"><div>Home-screen app<div class="set-desc">${IS_STANDALONE ? 'Running as an app' : 'Add to Home Screen to open it like an app'}</div></div>
    <button class="btn" id="installBtn">Install guide</button></div>
  <div class="set-row"><div>Context length<div class="set-desc">Applies when the model is reloaded (RoPE max 4096)</div></div>
    <select data-set-num="ctxLen">
      ${[1024, 2048, 4096].map(n => `<option value="${n}" ${settings.ctxLen === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select></div>
  <div class="set-row"><div>Model status<div class="set-desc">${engine ? esc(engineFileName) + ' · GPU ' + fmtBytes(engine.memBytes) : 'Not loaded'}</div></div>
    <button class="btn" id="setLoadBtn">${engine ? 'Replace / unload' : 'Load'}</button></div>
  <div class="set-row"><div>Show prompt (debug)<div class="set-desc">Display the exact system prompt sent to the model above each answer</div></div>${switchHtml('showPrompt')}</div>
  <div class="set-sec">Appearance</div>
  <div class="seg" data-seg="theme">${[['system','System'],['light','Light'],['dark','Dark']].map(([k, l]) =>
    `<button data-seg-val="${k}" class="${settings.theme === k ? 'active' : ''}">${l}</button>`).join('')}</div>
  <div style="margin-top:26px;font-size:12px;color:var(--muted);line-height:1.7">
    Architecture: 28 layers · dim 2048 · Mamba-2 SSD(H32×P64, N128, G4) ∥ GQA(16q/4kv, SWA-384, full every 4th layer) ·
    SwiGLU 6144 · vocab 128256 tied · Q8_0 INT8 WebGPU kernels (matvec + KV cache + SSD recurrent state)</div>`;
  b.querySelectorAll('[data-set-bool]').forEach(el => el.addEventListener('change', () => {
    settings[el.dataset.setBool] = el.checked; saveSettings();
  }));
  b.querySelectorAll('[data-set-num]').forEach(el => el.addEventListener('input', () => {
    const k = el.dataset.setNum;
    settings[k] = parseFloat(el.value); saveSettings();
    const lab = document.getElementById('slv-' + k);
    if (lab) lab.textContent = el.value;
  }));
  b.querySelectorAll('[data-set-str]').forEach(el => el.addEventListener('change', () => {
    settings[el.dataset.setStr] = el.value; saveSettings();
  }));
  b.querySelectorAll('[data-seg]').forEach(seg => {
    seg.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      settings[seg.dataset.seg] = btn.dataset.segVal; saveSettings();
      renderSettings(); applyTheme(); renderReasoningPill();
    }));
  });
  const ib = $('#installBtn');
  if (ib) ib.addEventListener('click', installApp);
  const lb = $('#setLoadBtn');
  if (lb) lb.addEventListener('click', () => { $('#settingsDrawer').classList.remove('show'); openLoadModal(); });
}

/* ---------------- model loading / OPFS ---------------- */
async function opfsModelFile() {
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('hybrid-model.gguf');
    const f = await fh.getFile();
    const expected = +(localStorage.getItem('hybrid2b.opfsSize') || 0);
    if (f.size === 0 || (expected && f.size !== expected)) {
      // partial/corrupt save from an interrupted copy: remove it
      await root.removeEntry('hybrid-model.gguf').catch(() => {});
      localStorage.removeItem('hybrid2b.opfsSize');
      return null;
    }
    return f;
  } catch (e) { return null; }
}
async function opfsSaveModel(file, onProgress) {
  if (navigator.storage.persist) await navigator.storage.persist().catch(() => {});
  if (navigator.storage.estimate) {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    if (quota && quota - usage < file.size * 1.05)
      throw new Error(`browser storage quota too small (${fmtBytes(quota - usage)} free, need ${fmtBytes(file.size)}). ` +
        'iPhone Safari usually allows far less than the 2.2GB model.');
  }
  const root = await navigator.storage.getDirectory();
  const fh = await root.getFileHandle('hybrid-model.gguf', { create: true });
  const writable = await fh.createWritable();
  try {
    const CH = 8 * 1024 * 1024;
    for (let off = 0; off < file.size; off += CH) {
      const buf = await file.slice(off, Math.min(file.size, off + CH)).arrayBuffer();
      await writable.write(buf);
      if (onProgress) onProgress(Math.min(1, (off + CH) / file.size));
    }
    await writable.close();
  } catch (e) {
    await writable.abort().catch(() => {});
    await root.removeEntry('hybrid-model.gguf').catch(() => {});
    localStorage.removeItem('hybrid2b.opfsSize');
    throw e;
  }
  localStorage.setItem('hybrid2b.opfsSize', String(file.size));
}
async function openLoadModal() {
  $('#loadOverlay').classList.add('show');
  renderPrecisionSeg();
  $('#iosNote').style.display = IS_IOS ? 'block' : 'none';
  const opfsOk = !!(navigator.storage && navigator.storage.getDirectory &&
    window.FileSystemFileHandle && FileSystemFileHandle.prototype.createWritable);
  $('#opfsRow').style.display = opfsOk ? 'flex' : 'none';
  $('#loadError').classList.remove('show');
  const saved = await opfsModelFile();
  $('#opfsLoadBtn').style.display = saved ? '' : 'none';
  if (saved) $('#opfsLoadBtn').textContent = `Load saved model (${fmtBytes(saved.size)})`;
  if (engine) {
    const c = engine.cfg;
    $('#specGrid').style.display = 'grid';
    $('#specGrid').innerHTML = [
      ['File', engineFileName], ['Stage', `${engine.meta.stage} · step ${engine.meta.step}`],
      ['Layers / dim', `${c.n_layers} / ${c.dim}`], ['Attention', `${c.n_heads}q/${c.n_kv_heads}kv · SWA-${c.swa_window}`],
      ['SSM', `H${c.n_ssm_heads}×P${c.ssm_head_dim} · N${c.ssm_state}`], ['FFN', `SwiGLU ${c.ffn_dim}`],
      ['Context', engine.ctxLen + ' tokens'], ['Precision', engine.quantMode === 'q4' ? '4-bit converted' : 'INT8 Q8_0'], ['GPU memory', fmtBytes(engine.memBytes)],
    ].map(([k, v]) => `<div><span>${k}</span><b>${esc(String(v))}</b></div>`).join('');
    $('#loadCloseBtn').textContent = 'Close';
  } else {
    $('#specGrid').style.display = 'none';
    $('#loadCloseBtn').textContent = 'Just look around';
  }
}
function renderPrecisionSeg() {
  const seg = $('#precisionSeg');
  if (!seg) return;
  seg.querySelectorAll('button').forEach(b =>
    b.classList.toggle('active', b.dataset.precision === settings.precision));
  const eff = resolvedPrecision();
  $('#precisionDesc').textContent = eff === 'q4'
    ? 'iPhone mode: converts to 4-bit while loading. About 1.25GB GPU memory — inside the Safari tab limit (~1.5–2GB). Quality is slightly below INT8.'
    : 'Runs INT8 (Q8_0) as-is. About 2.4GB GPU memory — for desktop/laptop. On iPhone Safari the tab may be killed.';
}
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstallPrompt = e; });
async function installApp() {
  if (IS_STANDALONE) { toast('Already running as a home-screen app'); return; }
  if (deferredInstallPrompt) { deferredInstallPrompt.prompt(); return; }
  toast(IS_IOS
    ? 'Tap Safari Share → "Add to Home Screen" to use it like an app'
    : 'Choose "Install app" or "Add to Home Screen" in the browser menu');
}
async function loadModelFile(file) {
  const errBox = $('#loadError');
  errBox.classList.remove('show');
  $('#loadProgress').classList.add('show');
  const setP = (frac, label) => {
    $('#lpBar').style.width = Math.round(frac * 100) + '%';
    $('#lpPct').textContent = Math.round(frac * 100) + '%';
    if (label) $('#lpText').textContent = label;
  };
  setP(0, 'Reading GGUF header…');
  try {
    if (engine) { engine.dispose(); engine = null; session = null; }
    const t0 = performance.now();
    const quantMode = resolvedPrecision();
    const effCtx = settings.ctxLen;
    await keepAwake(true);
    engine = await E.GpuEngine.load(E.blobSource(file), {
      ctxLen: effCtx,
      quantMode,
      chunkCap: IS_IOS ? 4 * 1024 * 1024 : 0,
      onProgress: frac => setP(frac, 'Uploading weights to GPU… (Q8_0 repack)'),
      onDeviceLost: info => {
        toast('GPU device lost: ' + (info.message || info.reason));
        engine = null; session = null; renderModelState();
      },
    });
    engineFileName = file.name;
    session = null;
    setP(1, 'Done');
    renderModelState(); renderEmpty();
    toast(`Model loaded (${((performance.now() - t0) / 1000).toFixed(1)}s, ${quantMode === 'q4' ? '4-bit converted' : 'INT8'}, GPU ${fmtBytes(engine.memBytes)})`);
    setTimeout(() => $('#loadOverlay').classList.remove('show'), 450);
    if ($('#opfsSave').checked) {
      toast('Copying model to browser storage…');
      opfsSaveModel(file, f => setP(f, 'Copying model to browser storage…')).then(() => toast('Model saved in browser storage'))
        .catch(e => toast('OPFS save failed: ' + e.message));
    }
  } catch (e) {
    engine = null; renderModelState();
    keepAwake(false);
    errBox.textContent = 'Load failed: ' + e.message +
      '\n\nCheck: 1) it is a parallel_ssd GGUF from your quantization code 2) a WebGPU browser (Chrome/Edge/Safari 26+) ' +
      '3) about 2.5GB of GPU memory is free (close other GPU tabs)';
    errBox.classList.add('show');
    $('#loadProgress').classList.remove('show');
  }
}

/* ---------------- prompt building ---------------- */
function systemBody(conv) {
  const parts = [];
  if (conv.reasoning && conv.reasoning !== 'off') {
    parts.push('Reasoning: ' + conv.reasoning);
    if (conv.reasoning !== 'low') parts.push(
      'Write your solution first. Then write "Answer:" followed by a complete, self-contained final answer ' +
      'that restates the question\'s result in full, so it makes sense on its own without reading the solution. ' +
      'Never refer to the solution above (no "This confirms...", "Therefore..." alone); state the actual result directly.');
  }
  if (settings.identity) parts.push(IDENTITY_PROMPT);
  if (settings.customSystem.trim()) parts.push(settings.customSystem.trim());
  if (conv.mode === 'work' && settings.template === 'llama') {
    parts.push('You are in Work mode. Break the task into steps, use tools to compute, verify, and ' +
      'produce files when useful. Check your work with tools before giving the final answer.');
    parts.push(TOOL_SYSTEM_PREFIX + JSON.stringify(TOOLS));
  }
  return parts.join('\n\n');
}
function systemKey(conv) {
  return JSON.stringify([conv.mode, conv.reasoning, settings.template, settings.identity, settings.customSystem, 'ans-v2']);
}
function turnTokens(role, text) {
  const tok = engine.tokenizer, sp = engine.special;
  return [sp.start_header_id, ...tok.encode(role), sp.end_header_id, ...tok.encode('\n\n' + text), sp.eot_id];
}
function assistantHeaderTokens() {
  const tok = engine.tokenizer, sp = engine.special;
  return [sp.start_header_id, ...tok.encode('assistant'), sp.end_header_id, ...tok.encode('\n\n')];
}
function assistantHistoryTokens(msg) {
  const tok = engine.tokenizer, sp = engine.special;
  const ids = [...assistantHeaderTokens()];
  const parts = msg.parts || [{ type: 'text', text: msg.content || '' }];
  for (const p of parts) {
    if (p.type === 'thinking') ids.push(...tok.encode(p.text + '\n\nAnswer:'));
    else if (p.type === 'answer' || p.type === 'text') ids.push(...tok.encode(p.text));
    else if (p.type === 'tool') {
      ids.push(sp.python_tag, ...tok.encode(JSON.stringify({ name: p.name, parameters: p.args })), sp.eom_id);
      ids.push(...turnTokens('ipython', String(p.result ?? '')));
      ids.push(...assistantHeaderTokens());
    }
  }
  ids.push(sp.eot_id);
  return ids;
}
function renderFullPrompt(conv) {
  const tok = engine.tokenizer, sp = engine.special;
  const msgs = conv.messages.filter((m, i) =>
    !(i === conv.messages.length - 1 && m.role === 'assistant' && m.streaming));
  if (settings.template !== 'llama') {
    const [u, a] = settings.template === 'qa' ? ['Q:', 'A:'] : ['User:', 'Assistant:'];
    let text = '';
    const sys = systemBody(conv);
    if (sys) text += sys + '\n\n';
    for (const msg of msgs) {
      if (msg.role === 'user') text += `${u} ${msg.content}\n`;
      else text += `${a} ${(msg.parts || []).filter(p => p.text).map(p => p.type === 'thinking' ? p.text + '\n\nAnswer:' : p.text).join('') || msg.content || ''}\n`;
    }
    text += `${a}`;
    return tok.encode(text);
  }
  const ids = [sp.begin_of_text];
  const sys = systemBody(conv);
  if (sys) ids.push(...turnTokens('system', sys));
  for (const msg of msgs) {
    if (msg.role === 'user') ids.push(...turnTokens('user', msg.content));
    else ids.push(...assistantHistoryTokens(msg));
  }
  ids.push(...assistantHeaderTokens());
  return ids;
}
function appendUserTokens(conv, userText) {
  const tok = engine.tokenizer, sp = engine.special;
  if (settings.template !== 'llama') {
    const [u, a] = settings.template === 'qa' ? ['Q:', 'A:'] : ['User:', 'Assistant:'];
    return tok.encode(`\n${u} ${userText}\n${a}`);
  }
  const ids = [];
  if (session && session.needsEot) ids.push(sp.eot_id);
  ids.push(...turnTokens('user', userText), ...assistantHeaderTokens());
  return ids;
}

/* ---------------- tools ---------------- */
function runJavascript(code) {
  return new Promise(resolve => {
    const workerSrc = `
      self.fetch = undefined; self.XMLHttpRequest = undefined; self.importScripts = undefined;
      self.onmessage = async (e) => {
        const logs = [];
        const fmt = v => { try { return typeof v === 'string' ? v : JSON.stringify(v); } catch (_) { return String(v); } };
        console.log = (...a) => logs.push(a.map(fmt).join(' '));
        console.error = (...a) => logs.push('[error] ' + a.map(fmt).join(' '));
        try {
          const fn = new Function('return (async () => { ' + e.data + ' })()');
          const result = await fn();
          self.postMessage({ ok: true, logs, result: result === undefined ? undefined : fmt(result) });
        } catch (err) {
          self.postMessage({ ok: false, logs, error: String(err && err.stack || err) });
        }
      };`;
    const worker = new Worker(URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' })));
    const timer = setTimeout(() => { worker.terminate(); resolve('Error: execution timed out (10s)'); }, 10000);
    worker.onmessage = e => {
      clearTimeout(timer); worker.terminate();
      const d = e.data;
      const out = [...d.logs];
      if (d.ok) { if (d.result !== undefined) out.push('=> ' + d.result); }
      else out.push('Error: ' + d.error);
      resolve(out.join('\n') || '(no output)');
    };
    worker.onerror = e => { clearTimeout(timer); worker.terminate(); resolve('Error: ' + e.message); };
    worker.postMessage(code);
  });
}
async function executeTool(conv, name, args) {
  args = args || {};
  switch (name) {
    case 'run_javascript': return runJavascript(String(args.code || ''));
    case 'list_files':
      return (conv.files || []).length
        ? conv.files.map(f => `${f.name} (${new Blob([f.content]).size} bytes)`).join('\n')
        : '(workspace is empty)';
    case 'read_file': {
      const f = (conv.files || []).find(x => x.name === args.path);
      return f ? f.content.slice(0, 12000) : `Error: file not found: ${args.path}`;
    }
    case 'write_file': {
      const path = String(args.path || 'output.txt').replace(/[\\/:*?"<>|]/g, '_');
      conv.files = conv.files || [];
      const existing = conv.files.find(x => x.name === path);
      if (existing) existing.content = String(args.content ?? '');
      else conv.files.push({ name: path, content: String(args.content ?? '') });
      saveConvs(); renderWorkspace();
      return `Saved file: ${path} (${new Blob([String(args.content ?? '')]).size} bytes)`;
    }
    case 'current_datetime': return new Date().toLocaleString('ko-KR', { dateStyle: 'full', timeStyle: 'medium' });
    default: return `Error: unknown tool: ${name}`;
  }
}
function parseToolCalls(text) {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const start = Math.min(...['{', '['].map(c => { const i = trimmed.indexOf(c); return i < 0 ? 1e9 : i; }));
  if (start < 1e9) candidates.push(trimmed.slice(start));
  for (const cand of candidates) {
    try {
      const v = JSON.parse(cand);
      const arr = Array.isArray(v) ? v : [v];
      if (arr.every(x => x && typeof x.name === 'string'))
        return arr.map(x => ({ name: x.name, args: x.parameters || x.arguments || x.args || {} }));
    } catch (e) {}
  }
  return null;
}

/* ---------------- generation ---------------- */
async function prefill(tokens, label) {
  const t0 = performance.now();
  let logits = null;
  for (let i = 0; i < tokens.length; i++) {
    if (stopRequested) throw new Error('__STOPPED__');
    logits = await engine.forward(tokens[i], i === tokens.length - 1);
    if (i % 8 === 7 || i === tokens.length - 1) {
      const rate = (i + 1) / ((performance.now() - t0) / 1000);
      setStatus(`${label} ${i + 1}/${tokens.length} tokens · ${rate.toFixed(1)} tok/s`, (i + 1) / tokens.length);
      await engine.sync();
      await new Promise(r => setTimeout(r, 0));
    }
  }
  setStatus(null);
  return logits;
}
function setGenerating(on) {
  generating = on;
  $('#sendBtn').innerHTML = on ? ICONS.stop : ICONS.send;
  $('#sendBtn').title = on ? 'Stop' : 'Send';
  updateSendEnabled();
}
function updateSendEnabled() {
  $('#sendBtn').disabled = !generating && !$('#input').value.trim() && pendingAttachments.length === 0;
}
async function generateResponse(conv, assistantMsg, userText) {
  const sp = engine.special;
  const key = systemKey(conv);
  let logits;
  const sessionValid = session && session.convId === conv.id && session.systemKey === key;
  if (!sessionValid) {
    engine.reset();
    const promptTokens = renderFullPrompt(conv);
    if (promptTokens.length >= engine.ctxLen)
      throw new Error(`Prompt exceeds the context (${engine.ctxLen} tokens): ${promptTokens.length} tokens. Start a new chat or shorten it.`);
    session = { convId: conv.id, systemKey: key, needsEot: false };
    logits = await prefill(promptTokens, 'Processing prompt');
  } else {
    const suffix = appendUserTokens(conv, userText);
    if (engine.pos + suffix.length >= engine.ctxLen)
      throw new Error('Context limit reached. Please start a new chat.');
    logits = await prefill(suffix, 'Processing prompt');
    session.needsEot = false;
  }
  const maxTokens = conv.mode === 'work' ? settings.maxTokensWork : settings.maxTokensChat;
  const budget = settings.budgetForcing
    ? (conv.reasoning === 'medium' ? settings.budgetMedium
      : conv.reasoning === 'high' ? settings.budgetHigh : 0) : 0;
  const rng = settings.seed >= 0 ? E.mulberry32(settings.seed + conv.messages.length) : null;
  const recent = [];
  let generated = 0, toolRounds = 0, forced = false, rewroteAnswer = false;
  let decodeMs = 0, decodeTokens = 0;
  const stopStrings = settings.template === 'qa' ? ['\nQ:'] : settings.template === 'plain' ? ['\nUser:'] : [];
  assistantMsg.parts = [];
  assistantMsg.debugPrompt = systemBody(conv);
  const msgIdx = conv.messages.indexOf(assistantMsg);
  let lastRender = 0;
  const renderNow = force => {
    const now = performance.now();
    if (force || now - lastRender > 90) { lastRender = now; updateAssistantDom(msgIdx); }
  };
  for (;;) {
    // one generation segment (until stop token / tool call / limits)
    const streamDec = engine.tokenizer.makeStreamDecoder();
    let segmentText = '', inTool = false, toolText = '', endToken = null;
    // separate output channels: thinking vs answer (split at the Answer: marker)
    const reasoningOn = conv.reasoning === 'medium' || conv.reasoning === 'high';
    const thinkPart = reasoningOn ? { type: 'thinking', text: '' } : null;
    const answerPart = { type: reasoningOn ? 'answer' : 'text', text: '' };
    if (thinkPart) assistantMsg.parts.push(thinkPart);
    assistantMsg.parts.push(answerPart);
    const syncChannels = () => {
      if (!thinkPart) { answerPart.text = segmentText; return; }
      const m = segmentText.match(/\n\nAnswer:\s*/);
      if (m) {
        thinkPart.text = segmentText.slice(0, m.index);
        answerPart.text = segmentText.slice(m.index + m[0].length);
      } else if (segmentText.startsWith('Answer:')) {
        thinkPart.text = '';
        answerPart.text = segmentText.replace(/^Answer:\s*/, '');
      } else {
        thinkPart.text = segmentText;
        answerPart.text = '';
      }
    };
    const textPart = answerPart; // budget/stop logic reads combined via segmentText
    for (;;) {
      if (stopRequested) { endToken = 'stopped'; break; }
      const tSample = performance.now();
      const tok = E.sampleToken(logits, settings, recent, rng);
      recent.push(tok); if (recent.length > 512) recent.shift();
      if (tok === sp.eot_id || tok === sp.end_of_text) { endToken = tok; break; }
      if (tok === sp.eom_id) { endToken = tok; break; }
      if (tok === sp.python_tag && conv.mode === 'work' && settings.template === 'llama') {
        inTool = true; generated++; decodeTokens++;
        logits = await engine.forward(tok, true);
        decodeMs += performance.now() - tSample;
        continue;
      }
      generated++; decodeTokens++;
      const piece = streamDec.push(tok);
      if (inTool) toolText += piece;
      else { segmentText += piece; syncChannels(); }
      renderNow(false);
      if (stopStrings.some(s => segmentText.endsWith(s))) {
        segmentText = segmentText.slice(0, -stopStrings.find(s => segmentText.endsWith(s)).length);
        syncChannels();
        endToken = 'stopstring'; break;
      }
      if (generated >= maxTokens) { endToken = 'maxtokens'; break; }
      if (engine.pos >= engine.ctxLen - 1) { endToken = 'ctxfull'; break; }
      // budget forcing: inject "\n\nAnswer:" and continue
      if (budget > 0 && !forced && !inTool && generated >= budget &&
          !segmentText.includes('Answer:')) {
        forced = true;
        const inject = engine.tokenizer.encode('\n\nAnswer:');
        segmentText += '\n\nAnswer:';
        syncChannels();
        renderNow(true);
        logits = await prefill(inject, 'Forcing Answer');
        decodeMs += performance.now() - tSample;
        continue;
      }
      logits = await engine.forward(tok, true);
      decodeMs += performance.now() - tSample;
    }
    if (!inTool) {
      segmentText += streamDec.flush(); syncChannels();
      // model omitted the Answer: marker -> finalize separation anyway
      if (thinkPart && thinkPart.text && !answerPart.text) {
        const paras = thinkPart.text.trim().split(/\n\s*\n/);
        if (thinkPart.text.length > 400 && paras.length > 1) {
          answerPart.text = paras.pop().trim();
          thinkPart.text = paras.join('\n\n').trim();
        } else {
          answerPart.text = thinkPart.text.trim();
          thinkPart.text = '';
        }
      }
    }
    renderNow(true);
    // tool call handling
    if (inTool && endToken !== 'stopped' && toolRounds < settings.maxToolRounds) {
      const calls = parseToolCalls(toolText);
      if (calls && calls.length) {
        toolRounds++;
        const results = [];
        for (const call of calls) {
          const part = { type: 'tool', name: call.name, args: call.args, status: 'running', open: true };
          assistantMsg.parts.push(part);
          renderNow(true);
          let result;
          if (settings.toolApproval === 'ask') {
            part.status = 'waiting';
            part.approvalId = 'ap' + Math.random().toString(36).slice(2);
            renderNow(true);
            const approved = await new Promise(res => pendingApprovals.set(part.approvalId, res));
            part.status = approved ? 'running' : 'error';
            renderNow(true);
            result = approved ? await executeTool(conv, call.name, call.args)
                               : 'User rejected execution.';
          } else {
            result = await executeTool(conv, call.name, call.args);
          }
          part.result = String(result).slice(0, 8000);
          part.status = String(result).startsWith('Error') ? 'error' : 'done';
          part.open = false;
          results.push({ name: call.name, result: part.result });
          renderNow(true);
        }
        const resultText = results.length === 1 ? results[0].result
          : JSON.stringify(results.map(r => ({ name: r.name, result: r.result })));
        const suffix = [];
        if (endToken === sp.eom_id) suffix.push(sp.eom_id);
        suffix.push(...turnTokens('ipython', resultText), ...assistantHeaderTokens());
        if (engine.pos + suffix.length >= engine.ctxLen) { session.needsEot = true; break; }
        logits = await prefill(suffix, 'Processing tool result');
        continue;
      }
      // unparseable tool call: show raw and finish
      textPart.text += '\n```json\n' + toolText.trim() + '\n```';
      session.needsEot = true;
      break;
    }
    // 답이 "This confirms..."식 참조 문장이면 접힌 추론 없이는 맥락이 없다.
    // 프롬프트 지시만으로는 학습 포맷을 못 이길 수 있어, 같은 세션에서 한 번
    // 다시 쓰게 해 답 채널만 교체한다 (추론 채널은 그대로).
    if (!inTool && !rewroteAnswer && conv.mode === 'chat' && settings.template === 'llama'
        && thinkPart && thinkPart.text.trim() && isReferentialAnswer(answerPart.text)
        && (endToken === sp.eot_id || endToken === sp.end_of_text)) {
      rewroteAnswer = true;
      const original = answerPart.text;
      try {
        const suffix = [sp.eot_id, ...turnTokens('user',
          'Restate the final answer so it stands on its own without the solution above. ' +
          'Name what the result is (for example, "The solutions of the equation are ..."). ' +
          'Do not say "This confirms" and do not refer to the solution. ' +
          'Give only the restated final answer.'), ...assistantHeaderTokens()];
        if (engine.pos + suffix.length + 8 < engine.ctxLen) {
          let rlogits = await prefill(suffix, 'Restating answer');
          const rdec = engine.tokenizer.makeStreamDecoder();
          let rtext = '';
          for (let i = 0; i < 220; i++) {
            if (stopRequested) break;
            const rtok = E.sampleToken(rlogits, settings, recent, rng);
            recent.push(rtok); if (recent.length > 512) recent.shift();
            if (rtok === sp.eot_id || rtok === sp.end_of_text || rtok === sp.eom_id) break;
            generated++; decodeTokens++;
            const t1 = performance.now();
            rtext += rdec.push(rtok);
            const cleaned = rtext.replace(/^\s*Answer:\s*/, '');
            if (cleaned.trim()) { answerPart.text = cleaned; renderNow(false); }
            if (engine.pos >= engine.ctxLen - 1) break;
            rlogits = await engine.forward(rtok, true);
            decodeMs += performance.now() - t1;
          }
          rtext += rdec.flush();
          const finalText = rtext.replace(/^\s*Answer:\s*/, '').trim();
          if (finalText && (!isReferentialAnswer(finalText) || finalText.length > original.length)) {
            answerPart.text = finalText;
            assistantMsg.meta = (assistantMsg.meta || '') + ' Answer restated for context.';
          } else {
            answerPart.text = original;
          }
          renderNow(true);
        }
      } catch (e) {
        answerPart.text = original;
        if (e.message !== '__STOPPED__') throw e;
      }
    }
    session.needsEot = endToken !== sp.eot_id;
    if (endToken === 'maxtokens') assistantMsg.meta = (assistantMsg.meta || '') + ' Max tokens reached.';
    if (endToken === 'ctxfull') assistantMsg.meta = (assistantMsg.meta || '') + ' Context full.';
    break;
  }
  const tokPerSec = decodeMs > 0 ? (decodeTokens / (decodeMs / 1000)) : 0;
  assistantMsg.meta = `${generated} tokens · ${tokPerSec.toFixed(1)} tok/s · reasoning ${REASONING_INFO[conv.reasoning][0]}` +
    (toolRounds ? ` · ${toolRounds} tool rounds` : '') + (assistantMsg.meta || '');
  renderWorkspace();
}
async function sendMessage(textOverride) {
  const input = $('#input');
  let text = (textOverride !== undefined ? textOverride : input.value).trim();
  if (generating) return;
  if (!text && pendingAttachments.length === 0) return;
  if (!engine) { openLoadModal(); toast('Load a model first'); return; }
  let conv = activeConv();
  if (!conv) {
    conv = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: '', mode: draftMode,
      reasoning: draftMode === 'work' ? settings.reasoningWork : settings.reasoningChat,
      messages: [], files: [], created: Date.now(), updated: Date.now(),
    };
    conversations.unshift(conv);
    activeConvId = conv.id;
  }
  // attachments
  if (pendingAttachments.length) {
    if (conv.mode === 'work') {
      conv.files = conv.files || [];
      for (const a of pendingAttachments) {
        const ex = conv.files.find(f => f.name === a.name);
        if (ex) ex.content = a.content; else conv.files.push(a);
      }
      text += (text ? '\n' : '') + pendingAttachments.map(a => `[Attached file: ${a.name}]`).join('\n');
    } else {
      for (const a of pendingAttachments)
        text += `\n\n--- File: ${a.name} ---\n${a.content.slice(0, 12000)}`;
    }
    pendingAttachments = [];
    renderAttachments(); renderWorkspace();
  }
  const userMsg = { role: 'user', content: text };
  conv.messages.push(userMsg);
  if (!conv.title) conv.title = text.replace(/\s+/g, ' ').slice(0, 42);
  conv.updated = Date.now();
  const assistantMsg = { role: 'assistant', parts: [], streaming: true, reasoning: conv.reasoning };
  conv.messages.push(assistantMsg);
  input.value = ''; autoResize(); updateSendEnabled();
  saveConvs(); renderSidebar(); renderThread(true);
  setGenerating(true);
  stopRequested = false;
  stickBottom = true;
  keepAwake(true);
  try {
    await generateResponse(conv, assistantMsg, text);
  } catch (e) {
    if (e.message === '__STOPPED__') { session = null; }
    else {
      assistantMsg.parts = assistantMsg.parts && assistantMsg.parts.length ? assistantMsg.parts : [{ type: 'text', text: '' }];
      const lastText = assistantMsg.parts.filter(p => p.text !== undefined).pop();
      if (lastText) lastText.text += `\n\n⚠️ Error: ${e.message}`;
      session = null;
    }
  } finally {
    assistantMsg.streaming = false;
    setGenerating(false);
    setStatus(null);
    keepAwake(false);
    conv.updated = Date.now();
    saveConvs(); renderSidebar(); renderThread(false); renderWorkspace();
    input.focus();
  }
}

/* ---------------- events / init ---------------- */
function autoResize() {
  const input = $('#input');
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 200) + 'px';
}
function newChat(mode) {
  if (generating) return;
  activeConvId = null;
  draftMode = mode || currentMode();
  session = null;
  renderSidebar(); renderMode(); renderThread(true);
  $('#input').focus();
  if (innerWidth <= 900) $('#sidebar').classList.add('hidden');
}
function selectConv(id) {
  if (generating) return;
  activeConvId = id;
  const conv = activeConv();
  if (conv) draftMode = conv.mode;
  renderSidebar(); renderMode(); renderThread(true);
  if (innerWidth <= 900) $('#sidebar').classList.add('hidden');
}
async function handleAttachFiles(fileList) {
  for (const file of fileList) {
    if (file.size > 2 * 1024 * 1024) { toast(`${file.name}: file over 2MB skipped`); continue; }
    try {
      const content = await file.text();
      pendingAttachments.push({ name: file.name, content });
    } catch (e) { toast(`${file.name} read failed`); }
  }
  renderAttachments(); updateSendEnabled();
}
function init() {
  $('#closeSidebar').innerHTML = ICONS.panel;
  $('#openSidebar').innerHTML = ICONS.menu;
  $('#newChatBtn').innerHTML = ICONS.edit + ' New chat';
  $('#modelBtnChevron').innerHTML = ICONS.chevD;
  $('#workspaceBtn').innerHTML = ICONS.folder;
  $('#settingsBtn').innerHTML = ICONS.settings;
  $('#attachBtn').innerHTML = ICONS.attach;
  $('#sendBtn').innerHTML = ICONS.send;
  $('#wsClose').innerHTML = ICONS.x;
  $('#settingsClose').innerHTML = ICONS.x;
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  if (innerWidth <= 900) $('#sidebar').classList.add('hidden');
  renderSidebar(); renderMode(); renderThread(true); renderModelState(); updateSendEnabled();

  $('#newChatBtn').addEventListener('click', () => newChat());
  $('#closeSidebar').addEventListener('click', () => $('#sidebar').classList.add('hidden'));
  $('#openSidebar').addEventListener('click', () => $('#sidebar').classList.toggle('hidden'));
  $('#modeChat').addEventListener('click', () => { if (currentMode() !== 'chat') newChat('chat'); });
  $('#modeWork').addEventListener('click', () => {
    if (currentMode() !== 'work') newChat('work');
    $('#workspacePanel').classList.add('show');
  });
  $('#workspaceBtn').addEventListener('click', () => $('#workspacePanel').classList.toggle('show'));
  $('#wsClose').addEventListener('click', () => $('#workspacePanel').classList.remove('show'));
  $('#themeBtn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    settings.theme = dark ? 'light' : 'dark'; saveSettings(); applyTheme();
  });
  $('#settingsBtn').addEventListener('click', () => { renderSettings(); $('#settingsDrawer').classList.add('show'); });
  $('#settingsClose').addEventListener('click', () => $('#settingsDrawer').classList.remove('show'));
  $('#modelBtn').addEventListener('click', openLoadModal);
  $('#modelCardBtn').addEventListener('click', openLoadModal);
  $('#loadCloseBtn').addEventListener('click', () => $('#loadOverlay').classList.remove('show'));
  $('#loadOverlay').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.classList.remove('show'); });
  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#modelFileInput').click());
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', e => {
    e.preventDefault(); dz.classList.remove('drag');
    const f = e.dataTransfer.files[0];
    if (f) loadModelFile(f);
  });
  $('#modelFileInput').addEventListener('change', e => {
    if (e.target.files[0]) loadModelFile(e.target.files[0]);
    e.target.value = '';
  });
  $('#opfsLoadBtn').addEventListener('click', async () => {
    const f = await opfsModelFile();
    if (f) { $('#opfsSave').checked = false; loadModelFile(f); }
  });
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && f.name.endsWith('.gguf')) { openLoadModal(); loadModelFile(f); }
    else if (e.dataTransfer.files.length) handleAttachFiles(e.dataTransfer.files);
  });
  $('#attachBtn').addEventListener('click', () => $('#attachFileInput').click());
  $('#wsUploadBtn').addEventListener('click', () => $('#attachFileInput').click());
  $('#attachFileInput').addEventListener('change', e => { handleAttachFiles(e.target.files); e.target.value = ''; });
  $('#attachList').addEventListener('click', e => {
    const btn = e.target.closest('[data-del-attach]');
    if (btn) { pendingAttachments.splice(+btn.dataset.delAttach, 1); renderAttachments(); updateSendEnabled(); }
  });
  const input = $('#input');
  input.addEventListener('input', () => { autoResize(); updateSendEnabled(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
  });
  $('#sendBtn').addEventListener('click', () => {
    if (generating) { stopRequested = true; toast('Stopping…'); }
    else sendMessage();
  });
  $('#reasoningPill').addEventListener('click', e => {
    const menu = $('#reasoningMenu');
    if (menu.classList.contains('show')) { menu.classList.remove('show'); return; }
    renderReasoningMenu();
    const r = e.currentTarget.getBoundingClientRect();
    menu.style.left = Math.max(8, r.left) + 'px';
    menu.style.bottom = (innerHeight - r.top + 8) + 'px';
    menu.classList.add('show');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#reasoningMenu') && !e.target.closest('#reasoningPill'))
      $('#reasoningMenu').classList.remove('show');
  });
  $('#reasoningMenu').addEventListener('click', e => {
    const btn = e.target.closest('[data-reasoning]');
    if (!btn) return;
    const val = btn.dataset.reasoning;
    const conv = activeConv();
    if (conv) { conv.reasoning = val; saveConvs(); }
    else if (draftMode === 'work') settings.reasoningWork = val;
    else settings.reasoningChat = val;
    saveSettings();
    $('#reasoningMenu').classList.remove('show');
    renderReasoningPill();
  });
  $('#convList').addEventListener('click', e => {
    const del = e.target.closest('[data-del-conv]');
    if (del) {
      e.stopPropagation();
      conversations = conversations.filter(c => c.id !== del.dataset.delConv);
      if (activeConvId === del.dataset.delConv) { activeConvId = null; session = null; }
      saveConvs(); renderSidebar(); renderMode(); renderThread(true);
      return;
    }
    const item = e.target.closest('[data-conv]');
    if (item) selectConv(item.dataset.conv);
  });
  $('#emptyState').addEventListener('click', e => {
    const chip = e.target.closest('[data-suggest]');
    if (chip) sendMessage(chip.dataset.suggest);
  });
  $('#thread').addEventListener('click', async e => {
    const codeBtn = e.target.closest('[data-copy-code]');
    if (codeBtn) {
      const code = codeBtn.closest('pre').querySelector('code').textContent;
      await navigator.clipboard.writeText(code).catch(() => {});
      toast('Code copied');
      return;
    }
    const approve = e.target.closest('[data-approve]'), reject = e.target.closest('[data-reject]');
    if (approve || reject) {
      const id = (approve || reject).dataset.approve || (approve || reject).dataset.reject;
      const res = pendingApprovals.get(id);
      if (res) { pendingApprovals.delete(id); res(!!approve); }
      return;
    }
    const toggle = e.target.closest('[data-tool-toggle]');
    if (toggle) {
      const [mi, pi] = toggle.dataset.toolToggle.split(':').map(Number);
      const conv = activeConv();
      if (conv && conv.messages[mi] && conv.messages[mi].parts[pi]) {
        conv.messages[mi].parts[pi].open = !conv.messages[mi].parts[pi].open;
        updateAssistantDom(mi);
      }
      return;
    }
    const act = e.target.closest('[data-act]');
    if (!act || generating) return;
    const conv = activeConv(); if (!conv) return;
    const idx = +act.dataset.idx, msg = conv.messages[idx];
    if (act.dataset.act === 'copy') {
      const text = msg.role === 'user' ? msg.content
        : (msg.parts || []).filter(p => p.text).map(p => p.type === 'thinking' ? p.text + '\n\nAnswer:' : p.text).join('');
      await navigator.clipboard.writeText(text).catch(() => {});
      toast('Copied');
    } else if (act.dataset.act === 'edit') {
      conv.messages = conv.messages.slice(0, idx);
      session = null;
      saveConvs(); renderThread(true);
      input.value = msg.content; autoResize(); updateSendEnabled(); input.focus();
    } else if (act.dataset.act === 'regen') {
      const userIdx = idx - 1;
      if (userIdx < 0 || conv.messages[userIdx].role !== 'user') return;
      const userText = conv.messages[userIdx].content;
      conv.messages = conv.messages.slice(0, userIdx + 1);
      const assistantMsg = { role: 'assistant', parts: [], streaming: true, reasoning: conv.reasoning };
      conv.messages.push(assistantMsg);
      session = null;
      saveConvs(); renderThread(true);
      if (!engine) { openLoadModal(); assistantMsg.streaming = false; renderThread(false); return; }
      setGenerating(true); stopRequested = false; stickBottom = true;
      try { await generateResponse(conv, assistantMsg, userText); }
      catch (err) {
        if (err.message === '__STOPPED__') { session = null; }
        else {
          assistantMsg.parts = [{ type: 'text', text: '⚠️ Error: ' + err.message }];
          session = null;
        }
      } finally {
        assistantMsg.streaming = false;
        setGenerating(false); setStatus(null);
        saveConvs(); renderThread(false); renderWorkspace();
      }
    }
  });
  $('#fileList').addEventListener('click', e => {
    const conv = activeConv(); if (!conv) return;
    const dl = e.target.closest('[data-dl-file]'), del = e.target.closest('[data-del-file]');
    if (dl) {
      const f = conv.files[+dl.dataset.dlFile];
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([f.content], { type: 'text/plain' }));
      a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } else if (del) {
      conv.files.splice(+del.dataset.delFile, 1);
      saveConvs(); renderWorkspace();
    }
  });
  $('#threadWrap').addEventListener('scroll', () => {
    const w = $('#threadWrap');
    stickBottom = w.scrollHeight - w.scrollTop - w.clientHeight < 120;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      $('#settingsDrawer').classList.remove('show');
      $('#reasoningMenu').classList.remove('show');
      $('#loadOverlay').classList.remove('show');
    }
  });
  $('#precisionSeg').addEventListener('click', e => {
    const btn = e.target.closest('[data-precision]');
    if (!btn) return;
    settings.precision = btn.dataset.precision; saveSettings(); renderPrecisionSeg();
  });
  $('#installBtn2').addEventListener('click', installApp);
  if (IS_STANDALONE) $('#installBtn2').style.display = 'none';
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // first run: open load modal if no model
  setTimeout(() => { if (!engine) openLoadModal(); }, 350);
}
document.addEventListener('DOMContentLoaded', init);

/* ================= Motion v3: direct manipulation ================= */
document.addEventListener('DOMContentLoaded', () => {
  const toggle = $('#modeToggle');
  // --- draggable Chat|Work thumb with velocity stretch + snap ---
  let drag = null;
  toggle.addEventListener('pointerdown', e => {
    const r = toggle.getBoundingClientRect();
    drag = { x0: e.clientX, t0: performance.now(), moved: false, rect: r,
             start: toggle.dataset.mode === 'work' ? 1 : 0, vx: 0, lastX: e.clientX, lastT: performance.now() };
    toggle.setPointerCapture(e.pointerId);
  });
  toggle.addEventListener('pointermove', e => {
    if (!drag) return;
    const half = drag.rect.width / 2;
    const dx = e.clientX - drag.x0;
    if (Math.abs(dx) > 4) drag.moved = true;
    if (!drag.moved) return;
    const now = performance.now();
    drag.vx = (e.clientX - drag.lastX) / Math.max(1, now - drag.lastT);
    drag.lastX = e.clientX; drag.lastT = now;
    let p = drag.start + dx / half;               // 0..1 across the track
    p = p < 0 ? p * 0.35 : p > 1 ? 1 + (p - 1) * 0.35 : p;  // rubber band
    toggle.classList.add('dragging');
    toggle.style.setProperty('--thumb-p', p.toFixed(3));
    toggle.style.setProperty('--thumb-stretch', (1 + Math.min(0.22, Math.abs(drag.vx) * 0.16)).toFixed(3));
  });
  const endDrag = e => {
    if (!drag) return;
    const wasDrag = drag.moved;
    const half = drag.rect.width / 2;
    let p = drag.start + (e.clientX - drag.x0) / half + drag.vx * 0.18;
    drag = null;
    toggle.classList.remove('dragging');
    toggle.style.removeProperty('--thumb-p');
    toggle.style.removeProperty('--thumb-stretch');
    if (!wasDrag) return;
    toggle.dataset.suppressClick = '1';
    e.preventDefault(); e.stopPropagation();
    const target = p > 0.5 ? 'work' : 'chat';
    if (target !== currentMode()) (target === 'work' ? $('#modeWork') : $('#modeChat')).click();
    else toggle.dataset.mode = target;
  };
  toggle.addEventListener('pointerup', endDrag);
  toggle.addEventListener('pointercancel', endDrag);
  toggle.addEventListener('click', e => { if (toggle.dataset.suppressClick) { e.stopPropagation(); delete toggle.dataset.suppressClick; } }, true);

  // --- scrim behind mobile sidebar / settings drawer ---
  const scrim = document.createElement('div');
  scrim.id = 'scrim';
  document.body.appendChild(scrim);
  const syncScrim = () => {
    const drawerOpen = $('#settingsDrawer').classList.contains('show');
    const sideOpen = innerWidth <= 900 && !$('#sidebar').classList.contains('hidden');
    scrim.classList.toggle('show', drawerOpen || sideOpen);
  };
  new MutationObserver(syncScrim).observe($('#settingsDrawer'), { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(syncScrim).observe($('#sidebar'), { attributes: true, attributeFilter: ['class'] });
  scrim.addEventListener('click', () => {
    $('#settingsDrawer').classList.remove('show');
    if (innerWidth <= 900) $('#sidebar').classList.add('hidden');
  });

  // --- swipe to close: drawer (right) and sidebar (left, mobile) ---
  const swipeClose = (el, dir, close) => {
    let sx = null, dx = 0;
    el.addEventListener('touchstart', e => { sx = e.touches[0].clientX; dx = 0; }, { passive: true });
    el.addEventListener('touchmove', e => {
      if (sx === null) return;
      dx = (e.touches[0].clientX - sx) * dir;
      if (dx > 0) { el.style.transition = 'none'; el.style.transform = `translateX(${dx * dir}px)`; }
    }, { passive: true });
    el.addEventListener('touchend', () => {
      el.style.transition = ''; el.style.transform = '';
      if (dx > 70) close();
      sx = null; dx = 0;
    });
  };
  swipeClose($('#settingsDrawer'), 1, () => $('#settingsDrawer').classList.remove('show'));
  swipeClose($('#sidebar'), -1, () => { if (innerWidth <= 900) $('#sidebar').classList.add('hidden'); });

  // --- send/stop icon morph pop ---
  const sendBtn = $('#sendBtn');
  new MutationObserver(() => {
    sendBtn.classList.remove('morph');
    void sendBtn.offsetWidth;
    sendBtn.classList.add('morph');
  }).observe(sendBtn, { childList: true });
});

