/* ============================================================
 * 小红书话题自动识别助手 —— Popup 逻辑
 * 1. 打开 Popup 时自动读取剪贴板并填充 textarea
 * 2. 点击按钮：向当前激活标签页注入页面脚本，自动关闭 Popup
 * ============================================================ */

const textarea = document.getElementById('content');
const confirmBtn = document.getElementById('confirmBtn');
const statusEl = document.getElementById('status');

window.addEventListener('DOMContentLoaded', async () => {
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
  const text = textarea.value;
  if (!text || !text.trim()) {
    setStatus('请先输入或粘贴正文内容', 'error');
    return;
  }
  confirmBtn.disabled = true;
  setStatus('正在插入…', '');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('未找到当前标签页');
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: insertIntoXhsEditor,
      args: [text],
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
async function insertIntoXhsEditor(rawText) {
  'use strict';

  /* ---------------- 选择器（已按小红书真实 DOM 校准） ---------------- */
  // 正文富文本编辑器（ProseMirror）
  const EDITOR_SELECTORS = [
    '.ProseMirror[contenteditable="true"]',
    'div[contenteditable="true"]',
    '[contenteditable="plaintext-only"]',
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

  showToast('全部完成 ✓');
  setTimeout(() => { if (toast) toast.remove(); }, 2500);
  return { ok: true, segments: segments.length, tags };
}
