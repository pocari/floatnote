import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { shortcutFromEvent, pretty } from "./shortcut";

type Level = "top" | "normal";

const LEVEL_LABEL: Record<Level, string> = { top: "常に最前面", normal: "通常" };

const levelEl = document.getElementById("level") as HTMLDivElement;
const levelBtns = Array.from(levelEl.querySelectorAll<HTMLButtonElement>("button[data-level]"));
const settingsBtn = document.getElementById("settings-btn") as HTMLButtonElement;
const toast = document.getElementById("toast") as HTMLDivElement;
const editor = document.getElementById("editor") as HTMLTextAreaElement;
const highlight = document.getElementById("highlight") as HTMLDivElement;
const editorWrap = document.getElementById("editor-wrap") as HTMLDivElement;

let toastTimer: number | undefined;
function showToast(msg: string) {
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 4000);
}

// ---------- window level ----------

let levelHotkey: string | null = null;

function renderLevel(level: Level) {
  levelBtns.forEach((b) => {
    const on = b.dataset.level === level;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", String(on));
  });
}

function renderLevelTitles() {
  const hint = levelHotkey ? `（${pretty(levelHotkey)} で切替）` : "";
  levelBtns.forEach((b) => (b.title = LEVEL_LABEL[b.dataset.level as Level] + hint));
}

levelEl.addEventListener("click", async (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-level]");
  if (!btn) return;
  try {
    await invoke("set_level", { level: btn.dataset.level as Level });
  } catch (err) {
    showToast(String(err));
  }
  editor.focus();
});

// ノートにフォーカスがあるときだけ効く順送りキー。editor の Tab 処理などより先に拾う
window.addEventListener("keydown", (e) => {
  if (!levelHotkey || e.repeat) return;
  const r = shortcutFromEvent(e);
  if (!r.ok || r.value !== levelHotkey) return;
  e.preventDefault();
  e.stopPropagation();
  invoke("cycle_level").catch((err) => showToast(String(err)));
}, true);

settingsBtn.addEventListener("click", () => invoke("open_settings").catch((e) => showToast(String(e))));

await listen<Level>("level-changed", (ev) => renderLevel(ev.payload));
await listen<string | null>("level-hotkey-changed", (ev) => { levelHotkey = ev.payload; renderLevelTitles(); });
renderLevel(await invoke<Level>("get_level"));
levelHotkey = await invoke<string | null>("get_level_hotkey");
renderLevelTitles();

// ---------- editor (plain text) ----------

let loadFailed = false;
const initial = await invoke<string>("load_note").catch((e) => {
  // 読み込めなかった状態で編集・保存すると既存ファイルを空で上書きしてしまうため、編集不可にする
  loadFailed = true;
  showToast(`読み込み失敗: ${e}（編集不可）`);
  return "";
});
editor.value = initial;
if (loadFailed) editor.readOnly = true;

let latest = initial;
let dirty = false;
let saveTimer: number | undefined;

async function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    await invoke("save_note", { content: latest });
  } catch (e) {
    dirty = true;
    showToast(`保存失敗: ${e}`);
  }
}

// ---------- URL highlight layer ----------
// textarea の背後に同じレイアウトで文字を描き、URL だけリンク風に見せる。入力は textarea が受ける。
const URL_RE = /https?:\/\/[^\s<>"'）」』】]+/g;
const TRAILING = /[.,;:!?)\]}]+$/;

function escapeHtml(t: string) {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const TASK_RE = /^(\s*[-*]\s+)(!+)(\s*)(.*)$/;
const HEAD_RE = /^#+\s+(.*\S)\s*$/;

type Range = { start: number; end: number };

// 行内の URL と検索ヒットを重ねて描く。両者の境界で区切った区間ごとに <a> / <mark> を付ける
function renderLine(line: string, marks: (Range & { current: boolean })[]): string {
  const links: (Range & { url: string })[] = [];
  for (const m of line.matchAll(URL_RE)) {
    let url = m[0];
    const trail = TRAILING.exec(url);
    if (trail) url = url.slice(0, -trail[0].length);
    links.push({ start: m.index!, end: m.index! + url.length, url });
  }
  if (links.length === 0 && marks.length === 0) return escapeHtml(line);

  const cuts = new Set([0, line.length]);
  for (const r of [...links, ...marks]) { cuts.add(r.start); cuts.add(r.end); }
  const points = [...cuts].sort((a, b) => a - b);
  let html = "";
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    let seg = escapeHtml(line.slice(a, b));
    const mark = marks.find((r) => r.start <= a && b <= r.end);
    if (mark) seg = `<mark${mark.current ? ' class="current"' : ""}>${seg}</mark>`;
    const link = links.find((r) => r.start <= a && b <= r.end);
    if (link) seg = `<a href="${escapeHtml(link.url)}">${seg}</a>`;
    html += seg;
  }
  return html;
}

function priorityClass(n: number) {
  return n >= 3 ? "p3" : n === 2 ? "p2" : "p1";
}

function renderHighlight(text: string) {
  const lines = text.split("\n");
  let offset = 0;
  let mi = 0;
  const out = lines.map((line, i) => {
    const t = TASK_RE.exec(line);
    // 検索語は改行を含まないので、ヒットは必ず1行に収まる
    const marks: (Range & { current: boolean })[] = [];
    const lineEnd = offset + line.length;
    while (mi < matches.length && matches[mi].start < lineEnd) {
      const m = matches[mi];
      marks.push({ start: m.start - offset, end: m.end - offset, current: mi === current });
      mi++;
    }
    offset = lineEnd + 1;
    const body = renderLine(line, marks);
    const cls = t ? ` class="ln ${priorityClass(t[2].length)}"` : ` class="ln"`;
    return `<span${cls} data-i="${i}">${body}</span>`;
  });
  // 末尾の改行分の高さを textarea と合わせる
  highlight.innerHTML = out.join("\n") + (text.endsWith("\n") ? "\u200b" : "");
}

// ---------- 検索（大文字小文字無視の部分一致） ----------
// ヒット箇所は highlight レイヤーの <mark> で描く。テキストは書き換えない
const searchEl = document.getElementById("search") as HTMLDivElement;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const searchCount = document.getElementById("search-count") as HTMLSpanElement;

let matches: Range[] = [];
let current = -1;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// pickFrom を渡すとその位置以降の最初のヒットを current にする。省略時は current を維持
function updateMatches(pickFrom?: number) {
  const q = searchEl.hidden ? "" : searchInput.value;
  matches = [];
  if (q) {
    for (const m of editor.value.matchAll(new RegExp(escapeRe(q), "giu"))) {
      matches.push({ start: m.index!, end: m.index! + m[0].length });
    }
  }
  if (matches.length === 0) current = -1;
  else if (pickFrom !== undefined) {
    const i = matches.findIndex((m) => m.start >= pickFrom);
    current = i === -1 ? 0 : i;
  } else current = Math.min(Math.max(current, 0), matches.length - 1);
  searchCount.textContent = q ? `${current + 1}/${matches.length}` : "";
  searchCount.classList.toggle("none", !!q && matches.length === 0);
}

function revealCurrent() {
  const el = highlight.querySelector<HTMLElement>("mark.current");
  if (!el) return;
  const top = el.offsetTop;
  if (top < editor.scrollTop || top + el.offsetHeight > editor.scrollTop + editor.clientHeight) {
    editor.scrollTop = Math.max(0, top - editor.clientHeight / 3);
  }
}

function refreshSearch(pickFrom?: number) {
  updateMatches(pickFrom);
  renderHighlight(editor.value);
  revealCurrent();
}

function stepSearch(delta: number) {
  if (matches.length === 0) return;
  current = (current + delta + matches.length) % matches.length;
  refreshSearch();
  if (document.activeElement === editor) {
    const m = matches[current];
    editor.setSelectionRange(m.start, m.end);
  }
}

function openSearch() {
  const { selectionStart: s, selectionEnd: e, value } = editor;
  const sel = value.slice(s, e);
  if (sel && !sel.includes("\n")) searchInput.value = sel;
  searchEl.hidden = false;
  searchInput.focus();
  searchInput.select();
  refreshSearch(s);
}

function closeSearch() {
  const m = matches[current];
  searchEl.hidden = true;
  refreshSearch();
  editor.focus();
  if (m) editor.setSelectionRange(m.start, m.end);
}

searchInput.addEventListener("input", () => refreshSearch(editor.selectionStart));
searchInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  stepSearch(e.shiftKey ? -1 : 1);
});
document.getElementById("search-prev")!.addEventListener("click", () => stepSearch(-1));
document.getElementById("search-next")!.addEventListener("click", () => stepSearch(1));
document.getElementById("search-close")!.addEventListener("click", closeSearch);

// ⌘F で開く、⌘G / ⇧⌘G で次 / 前、Esc で閉じる
window.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const cmd = e.metaKey && !e.ctrlKey && !e.altKey;
  const key = e.key.toLowerCase();
  if (cmd && !e.shiftKey && key === "f") {
    e.preventDefault();
    openSearch();
  } else if (cmd && key === "g" && !searchEl.hidden) {
    e.preventDefault();
    stepSearch(e.shiftKey ? -1 : 1);
  } else if (e.key === "Escape" && !searchEl.hidden) {
    e.preventDefault();
    closeSearch();
  }
});

// ---------- 今やる（優先タスク抽出） ----------
const focusEl = document.getElementById("focus") as HTMLElement;
const focusList = document.getElementById("focus-list") as HTMLUListElement;

type Task = { line: number; priority: number; text: string; project: string };

function extractTasks(text: string): Task[] {
  const tasks: Task[] = [];
  let project = "";
  text.split("\n").forEach((line, i) => {
    const h = HEAD_RE.exec(line);
    if (h) { project = h[1]; return; }
    const t = TASK_RE.exec(line);
    if (t && t[4].trim()) tasks.push({ line: i, priority: t[2].length, text: t[4].trim(), project });
  });
  // 優先度の高い順、同じ優先度なら本文の出現順
  return tasks.sort((a, b) => b.priority - a.priority || a.line - b.line);
}

function renderFocus(text: string) {
  const tasks = extractTasks(text);
  focusEl.hidden = tasks.length === 0;
  focusList.innerHTML = tasks
    .map((t) =>
      `<li class="${priorityClass(t.priority)}" data-line="${t.line}" title="${escapeHtml(t.text)}">` +
      `<span class="proj">${escapeHtml(t.project)}</span><span class="task">${escapeHtml(t.text)}</span></li>`)
    .join("");
}

function jumpToLine(n: number) {
  const lines = editor.value.split("\n");
  let start = 0;
  for (let i = 0; i < n; i++) start += lines[i].length + 1;
  editor.focus();
  editor.setSelectionRange(start, start + lines[n].length);
  const el = highlight.querySelector<HTMLElement>(`.ln[data-i="${n}"]`);
  if (el) editor.scrollTop = Math.max(0, el.offsetTop - editor.clientHeight / 3);
}

focusList.addEventListener("click", (e) => {
  const li = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-line]");
  if (li) jumpToLine(Number(li.dataset.line));
});


function linkAt(x: number, y: number): string | null {
  for (const a of highlight.querySelectorAll<HTMLAnchorElement>("a")) {
    for (const r of a.getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return a.getAttribute("href");
    }
  }
  return null;
}

// ⌘+クリックで URL を既定ブラウザで開く。通常クリックはカーソル移動のまま
editor.addEventListener("mousedown", (e) => {
  if (!e.metaKey || e.button !== 0) return;
  const url = linkAt(e.clientX, e.clientY);
  if (!url) return;
  e.preventDefault();
  openUrl(url).catch((err) => showToast(`開けません: ${err}`));
});
editor.addEventListener("scroll", () => {
  highlight.scrollTop = editor.scrollTop;
  highlight.scrollLeft = editor.scrollLeft;
});
// ⌘ を押している間だけカーソルをポインタにして「開ける」ことを示す
window.addEventListener("keydown", (e) => { if (e.key === "Meta") editorWrap.classList.add("cmd"); });
window.addEventListener("keyup", (e) => { if (e.key === "Meta") editorWrap.classList.remove("cmd"); });
window.addEventListener("blur", () => editorWrap.classList.remove("cmd"));

renderHighlight(initial);
renderFocus(initial);

editor.addEventListener("input", () => {
  latest = editor.value;
  updateMatches();
  renderHighlight(latest);
  renderFocus(latest);
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 500);
});

// Tab inserts two spaces instead of moving focus.
// With a multi-line selection, Tab / Shift+Tab indents / outdents every selected line.
editor.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  const { selectionStart: s, selectionEnd: en, value } = editor;
  const lineStart = value.lastIndexOf("\n", s - 1) + 1;
  const multiLine = value.slice(s, en).includes("\n");

  if (multiLine) {
    // Exclude a trailing newline so the line after the selection is not touched
    const blockEnd = en > s && value[en - 1] === "\n" ? en - 1 : en;
    let lineEnd = value.indexOf("\n", blockEnd);
    if (lineEnd === -1) lineEnd = value.length;
    const lines = value.slice(lineStart, lineEnd).split("\n");
    let firstDelta = 0;
    const out = lines.map((line, i) => {
      if (e.shiftKey) {
        const m = /^( {1,2})/.exec(line);
        const n = m ? m[1].length : 0;
        if (i === 0) firstDelta = -n;
        return line.slice(n);
      }
      if (i === 0) firstDelta = 2;
      return "  " + line;
    });
    const replaced = out.join("\n");
    editor.setRangeText(replaced, lineStart, lineEnd, "end");
    const newStart = Math.max(lineStart, s + firstDelta);
    const newEnd = lineStart + replaced.length + (en - blockEnd);
    editor.setSelectionRange(newStart, newEnd);
  } else if (e.shiftKey) {
    const m = /^( {1,2})/.exec(value.slice(lineStart));
    if (!m) return;
    editor.setRangeText("", lineStart, lineStart + m[1].length, "end");
    editor.setSelectionRange(Math.max(lineStart, s - m[1].length), Math.max(lineStart, en - m[1].length));
  } else {
    editor.setRangeText("  ", s, en, "end");
  }
  editor.dispatchEvent(new Event("input"));
});

window.addEventListener("blur", flush);
window.addEventListener("beforeunload", flush);

// ---------- focus ----------
function focusEditor() {
  editor.focus();
}
window.addEventListener("focus", () => {
  const tag = document.activeElement?.tagName;
  if (tag !== "BUTTON" && tag !== "INPUT") focusEditor();
});
editor.setSelectionRange(editor.value.length, editor.value.length);
focusEditor();
