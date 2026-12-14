/* ============================================================
 * 小红书话题自动识别助手 —— Popup 逻辑
 * 1. 打开 Popup 时自动读取剪贴板并填充 textarea
 * 2. 点击按钮：向当前激活标签页注入页面脚本，自动关闭 Popup
 * ============================================================ */

const textarea = document.getElementById('content');
const confirmBtn = document.getElementById('confirmBtn');
const statusEl = document.getElementById('status');
const originalToggle = document.getElementById('originalToggle');
const timerToggle = document.getElementById('timerToggle');
const timerPanel = document.getElementById('timerPanel');
const timerInfo = document.getElementById('timerInfo');
const incBtn = document.getElementById('incBtn');
const resetBtn = document.getElementById('resetBtn');

/* ---------------- 排期定时器：状态与持久化 ---------------- */
// 规则：开启即从 0 开始；0 = 立即发布（不碰定时）；
// 每发完一篇手动 +1，下一篇 = 今天 + N 天的 09:00。
let timerEnabled = false;
let timerCount = 0;

const STORE_KEYS = ['xhsTimerEnabled', 'xhsTimerCount'];

function fmtTargetDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    full: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 09:00`,
    pretty: `${d.getMonth() + 1}月${d.getDate()}日 09:00`,
  };
}

function renderTimerPanel() {
  timerPanel.style.display = timerEnabled ? 'block' : 'none';
  if (!timerEnabled) return;
  if (timerCount <= 0) {
    timerInfo.innerHTML = '本篇：<b>立即发布</b>（不设定时）。发完后点「+1」排下一篇。';
  } else {
    const t = fmtTargetDate(timerCount);
    timerInfo.innerHTML = `本篇将自动设为定时发布：<b>${t.pretty}</b><br>（已排 ${timerCount} 天，发完点「+1」继续）`;
  }
}

async function loadTimerState() {
  const s = await chrome.storage.local.get(STORE_KEYS);
  timerEnabled = !!s.xhsTimerEnabled;
  timerCount = Number(s.xhsTimerCount) || 0;
  timerToggle.checked = timerEnabled;
  renderTimerPanel();
}

async function saveTimerState() {
  await chrome.storage.local.set({ xhsTimerEnabled: timerEnabled, xhsTimerCount: timerCount });
  renderTimerPanel();
}

timerToggle.addEventListener('change', async () => {
  timerEnabled = timerToggle.checked;
  if (timerEnabled) timerCount = 0; // 重新开启：清零重来
  await saveTimerState();
});

incBtn.addEventListener('click', async () => {
  timerCount += 1;
  await saveTimerState();
});

resetBtn.addEventListener('click', async () => {
  timerCount = 0;
  await saveTimerState();
});

// 解析剪贴板格式：
//   ## 标题
//   标题文字（可多行）
//   ## 正文（含标签）
//   正文…
// 若无「## 标题」分区，则整体当正文
function parseContent(raw) {
  const lines = raw.split('\n');
  let title = '';
  let body = raw;
  const titleIdx = lines.findIndex((l) => /^#{1,4}\s*标题/.test(l.trim()));
  if (titleIdx !== -1) {
    const titleLines = [];
    let i = titleIdx + 1;
    while (i < lines.length && !lines[i].trim()) i++;
    while (i < lines.length && !/^#{1,4}\s/.test(lines[i].trim()) && lines[i].trim()) {
      titleLines.push(lines[i].trim());
      i++;
    }
    title = titleLines.join(' ').trim();
    const bodyIdx = lines.findIndex((l, j) => j > titleIdx && /^#{1,4}\s*正文/.test(l.trim()));
    const bodyStart = bodyIdx !== -1 ? bodyIdx + 1 : i;
    body = lines.slice(bodyStart).join('\n').trim();
  }
  return { title, body };
}

window.addEventListener('DOMContentLoaded', async () => {
  await loadTimerState();
  try {
    const text = await navigator.clipboard.readText();
    if (text && text.trim()) {
      textarea.value = text;
      setStatus('已自动读取剪贴板内容', 'ok');
    } else {
      setStatus('剪贴板为空，请手动粘贴正文', '');
    }
  } catch (e) {
    setStatus('剪贴板读取被拦截，可手动 Ctrl+V 粘贴', '');
  }
});

confirmBtn.addEventListener('click', async () => {
  const raw = textarea.value;
  if (!raw || !raw.trim()) {
    setStatus('请先输入或粘贴正文内容', 'error');
    return;
  }
  confirmBtn.disabled = true;
  setStatus('正在插入…', '');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('未找到当前标签页');
    const { title, body } = parseContent(raw);
    // 排期：开启且 count>0 时，本篇自动设定时；count=0 不碰定时
    let scheduleText = null;
    if (timerEnabled && timerCount > 0) {
      scheduleText = fmtTargetDate(timerCount).full;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: insertIntoXhsEditor,
      args: [{
        title,
        body,
        enableOriginal: originalToggle.checked,
        scheduleText,
      }],
    });
    window.close();
  } catch (e) {
    confirmBtn.disabled = false;
    setStatus('注入失败：' + (e && e.message ? e.message : e), 'error');
  }
});

function setStatus(msg, type) {
  statusEl.textContent = msg || '';
  statusEl.className = 'status' + (type ? ' ' + type : '');
}


/* ============================================================
 * 注入到页面隔离世界执行的自包含脚本
 * ============================================================ */
async function insertIntoXhsEditor(options) {
  'use strict';

  const rawText = options.body || '';
  const titleText = options.title || '';
  const enableOriginal = !!options.enableOriginal;
  const scheduleText = options.scheduleText || ''; // 如 "2026-12-15 09:00"，空 = 不设定时

  /* ---------------- 选择器（已按小红书真实 DOM 校准） ---------------- */
  // 正文富文本编辑器（ProseMirror）
  const EDITOR_SELECTORS = [
    '.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"]',
    '[contenteditable="plaintext-only"]',
  ];

  // 标题输入框候选（小红书发布页顶部的标题框）
  const TITLE_SELECTORS = [
    'input[placeholder*="标题"]',
    'textarea[placeholder*="标题"]',
    'input[id*="title" i]',
    'textarea[id*="title" i]',
    '.title-input input',
    'div[class*="title"] input',
  ];

  // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
  // ★  话题联想浮层 + 候选项（小红书真实结构）：                  ★
  // ★    浮层容器  #creator-editor-topic-container               ★
  // ★    每条候选   #creator-editor-topic-container .item       ★
  // ★    候选名     .item .name                                  ★
  // ★  若改版，用 DevTools 看新的容器 id / item class，替换下面   ★
  // ★  TOPIC_CONTAINER / TOPIC_ITEM 两个常量即可。              ★
  // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
  const TOPIC_CONTAINER = '#creator-editor-topic-container';
  const TOPIC_ITEM = '.item';

  const POLL_INTERVAL = 20;    // 高频轮询，命中立即返回
  const POPUP_TIMEOUT = 2000;  // 等联想浮层出现的上限（受对方接口网络限制）
  const CLOSE_TIMEOUT = 300;   // 选中后等浮层关闭

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------- 页面浮动提示（可关掉） ---------------- */
  let toast = null;
  function showToast(msg) {
    if (!toast) {
      toast = document.createElement('div');
      Object.assign(toast.style, {
        position: 'fixed', right: '16px', top: '16px', zIndex: 999999,
        background: 'rgba(255,36,66,.95)', color: '#fff',
        font: '13px/1.6 sans-serif', padding: '8px 14px',
        borderRadius: '8px', boxShadow: '0 2px 10px rgba(0,0,0,.2)',
        maxWidth: '260px',
      });
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
  }

  /* ---------------- 定位编辑器 ---------------- */
  function findEditor() {
    for (const sel of EDITOR_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.isContentEditable) return el;
    }
    let best = null, bestArea = 0;
    document
      .querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"]')
      .forEach((el) => {
        const r = el.getBoundingClientRect();
        const area = r.width * r.height;
        if (el.isContentEditable && area > bestArea) { best = el; bestArea = area; }
      });
    return best;
  }

  const editor = findEditor();
  if (!editor) {
    alert('【小红书话题助手】未找到正文编辑器，请确认停留在“创作服务平台-发布笔记”页面。');
    return { ok: false, reason: 'no-editor' };
  }

  function placeCaretAtEnd(el) {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  placeCaretAtEnd(editor);

  /* ---------------- 填写标题 ---------------- */
  function isVisibleEl(el) {
    if (!el || el.nodeType !== 1) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  }

  function findTitleInput() {
    for (const sel of TITLE_SELECTORS) {
      const el = [...document.querySelectorAll(sel)].find(isVisibleEl);
      if (el) return el;
    }
    return null;
  }

  function fillTitle() {
    if (!titleText) return;
    const input = findTitleInput();
    if (!input) { showToast('未找到标题框，跳过填标题'); return; }
    input.focus();
    // 用原生 setter 触发框架（Vue/React）状态同步
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(input, titleText);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    showToast('已填入标题：' + titleText);
  }

  fillTitle();

  /* ---------------- 勾选原创声明 ---------------- */
  async function enableOriginalClaim() {
    if (!enableOriginal) return;
    await sleep(300); // 等正文渲染完再找开关

    // 小红书真实结构：
    //   .custom-switch-card  → 内有 span.has-tips "原创声明"
    //     .custom-switch-switch .d-switch.d-clickable  ← 点击区
    //       .d-switch-box .d-switch-top
    //         span.d-switch-simulator.unchecked|checked  ← 状态
    const cards = [...document.querySelectorAll('.custom-switch-card, [class*="custom-switch"]')];
    const card = cards.find((el) => /原创声明/.test(el.textContent) && isVisibleEl(el));
    if (!card) { showToast('未找到原创声明开关，跳过'); return; }

    const simulator = card.querySelector('.d-switch-simulator');
    const isOn = simulator && !simulator.classList.contains('unchecked');
    if (isOn) { showToast('原创声明已开启'); return; }

    const clickable = card.querySelector('.d-switch.d-clickable') || card;
    realClick(clickable);

    // 点击后可能弹出确认框，等 1.5s 找「确认 / 同意 / 声明原创」按钮并点掉
    const start = Date.now();
    while (Date.now() - start < 1500) {
      await sleep(60);
      const btn = [...document.querySelectorAll('button, [class*="btn"], [class*="button"], span, div')]
        .filter((el) => isVisibleEl(el) && el.children.length <= 2 &&
          /^(确认|同意|确定|声明原创|我知道了)$/.test((el.textContent || '').trim()));
      if (btn.length) { realClick(btn[btn.length - 1]); break; }
    }
    showToast('已开启原创声明');
  }

  /* ---------------- 定时发布 ---------------- */
  // 真实 DOM（用户提供）：
  //   开关卡  .custom-switch-card 内含 span.has-tips「定时发布」
  //     .d-switch.d-clickable 点击区；.d-switch-simulator.unchecked = 关
  //   时间框  .d-datepicker-input-filter input.d-text，值格式 "2026-12-14 18:38"
  async function setupSchedulePublish() {
    if (!scheduleText) return; // count=0：不碰定时，立即发布

    await sleep(300);
    const cards = [...document.querySelectorAll('.custom-switch-card')];
    const card = cards.find((el) => /定时发布/.test(el.textContent) && isVisibleEl(el));
    if (!card) { showToast('未找到定时发布开关，跳过定时'); return; }

    const simulator = card.querySelector('.d-switch-simulator');
    const isOn = simulator && !simulator.classList.contains('unchecked');
    if (!isOn) {
      realClick(card.querySelector('.d-switch.d-clickable') || card);
      await sleep(900); // 等日期时间框渲染出来
    }

    const input = await waitFor(() => {
      const el = document.querySelector('.d-datepicker-input-filter input.d-text')
        || document.querySelector('.d-datepicker input');
      return el && isVisibleEl(el) ? el : null;
    }, 3000);
    if (!input) { showToast('未找到定时时间框，跳过定时'); return; }

    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, scheduleText);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', keyCode: 13 }));
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter', keyCode: 13 }));
    input.blur();
    showToast('已设定时发布：' + scheduleText);
  }

  /* ---------------- 模拟输入 ---------------- */
  function insertText(text) {
    if (!text) return;
    editor.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) {}
    if (!ok) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      editor.dispatchEvent(new InputEvent('input', {
        bubbles: true, data: text, inputType: 'insertText',
      }));
    }
  }

  function insertPlain(text) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (line) insertText(line);
      if (i < lines.length - 1) {
        try { document.execCommand('insertParagraph'); } catch (e) {}
      }
    });
  }

  /* ---------------- 按 #话题 拆分 ---------------- */
  function splitSegments(text) {
    const re = /(#[^\s#]+)/g;
    const out = [];
    let last = 0, m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) out.push({ type: 'text', value: text.slice(last, m.index) });
      out.push({ type: 'tag', value: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
    return out;
  }

  /* ---------------- 浮层 / 候选项 ---------------- */
  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  }

  function container() {
    const box = document.querySelector(TOPIC_CONTAINER);
    return box && isVisible(box) ? box : null;
  }

  function currentItems() {
    const box = container();
    if (!box) return [];
    return [...box.querySelectorAll(TOPIC_ITEM)].filter(isVisible);
  }

  // 选最合适的一条：优先名字完全匹配；否则跳过“新建话题”取第一条真实候选
  function pickItem(tag) {
    const items = currentItems();
    if (!items.length) return null;
    const target = tag.replace(/^#/, '').trim();
    for (const it of items) {
      const name = (it.querySelector('.name')?.textContent || '').replace(/^#/, '').trim();
      if (name === target) return it;
    }
    const real = items.find((it) => !it.querySelector('.num.newTopic'));
    return real || items[0];
  }

  function waitFor(fn, timeout) {
    return new Promise((resolve) => {
      const start = Date.now();
      const timer = setInterval(() => {
        const v = fn();
        if (v) { clearInterval(timer); resolve(v); }
        else if (Date.now() - start > timeout) { clearInterval(timer); resolve(null); }
      }, POLL_INTERVAL);
    });
  }

  /* ---------------- 真实鼠标点击 ---------------- */
  function realClick(el) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const opts = {
      bubbles: true, cancelable: true, view: window,
      clientX: cx, clientY: cy, button: 0,
    };
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  /* ---------------- 处理一个 #话题 ---------------- */
  async function insertTag(tag) {
    showToast('输入 ' + tag + ' …');
    insertText(tag);                                   // 触发联想
    await waitFor(() => currentItems().length ? true : null, POPUP_TIMEOUT);
    const item = pickItem(tag);
    if (item) {
      realClick(item);                                 // 选中 → 蓝色话题标签
      await waitFor(() => !container() ? true : null, CLOSE_TIMEOUT);
    } else {
      insertText(' ');                                 // 超时未联想：补空格防粘连
    }
  }

  /* ---------------- 顺序执行 ---------------- */
  const segments = splitSegments(rawText);
  let done = 0, tags = segments.filter((s) => s.type === 'tag').length;
  for (const seg of segments) {
    if (seg.type === 'text') {
      insertPlain(seg.value);
    } else {
      await insertTag(seg.value);
      done++;
      showToast(`已识别 ${done}/${tags} 个话题`);
    }
  }

  await enableOriginalClaim();
  await setupSchedulePublish();

  showToast('全部完成 ✓');
  setTimeout(() => { if (toast) toast.remove(); }, 2500);
  return { ok: true, segments: segments.length, tags };
}
