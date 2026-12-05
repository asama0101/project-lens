// 入力欄の時刻の部品（開始・長さ・終了と、長さのボタン）の画面とイベント。連動の計算は core/timefield.js。
// 値の変換は純関数（applyEdit・applyStep・applyChip・readValues）に置き、DOM の部分は薄く保つ。
import { esc } from "./common.js";
import { parseClock, parseLength, stepLength, relink, LEN_CHIPS } from "../core/timefield.js";

const isEmpty = (s) => String(s ?? "").trim() === "";
const clean = (r) => ({ start: r.start, len: r.len, end: r.end });

/** 編集した欄 edited（"start"|"len"|"end"）の値を、ほかの欄へ反映する。戻りは { values, error } */
export function applyEdit(vals, edited, { allowEmptyStart = false } = {}) {
  if (allowEmptyStart && isEmpty(vals.start)) return { values: vals, error: null };
  const r = relink(vals, edited);
  return { values: clean(r), error: r.error };
}

/** 長さの「−」「＋」。長さが空・不正なら何もしない。超えるとき（エラー）は長さを変えない */
export function applyStep(vals, dir) {
  const len = parseLength(vals.len);
  if (!len) return { values: vals, error: null };
  const r = relink({ ...vals, len: String(stepLength(len, dir)) }, "len");
  return r.error ? { values: vals, error: r.error } : { values: clean(r), error: null };
}

/** 長さのボタン。その分を長さに入れる（超えるときは、「＋」と同じく長さも終了も変えず、エラーを出す） */
export function applyChip(vals, min) {
  const r = relink({ ...vals, len: String(min) }, "len");
  return r.error ? { values: vals, error: r.error } : { values: clean(r), error: null };
}

/** フォーカスが外れたとき、開始・終了を "HH:MM" にそろえる（不正はそのまま） */
export function normalizeClocks(vals) {
  return { ...vals, start: parseClock(vals.start) ?? vals.start, end: parseClock(vals.end) ?? vals.end };
}

/** 保存時の読み取り。各欄を自分で検査する（relink は兄弟の欄が不正なときは黙るため）。len は分（数）か null */
export function readValues(vals, { allowEmptyStart = false } = {}) {
  const n = normalizeClocks(vals);
  const out = { start: n.start, len: parseLength(n.len), end: n.end, error: null };
  if (allowEmptyStart && isEmpty(n.start)) return out;
  for (const edited of ["start", "len", "end"]) {
    const e = relink(n, edited).error;
    if (e) { out.error = e; break; }
  }
  return out;
}

/** 開始・終了・長さの初期値。end も len もなければ 60 分 */
function initial({ start, end, len }) {
  const s = start ?? "";
  if (!isEmpty(end)) {
    const r = relink({ start: s, len: len == null ? "" : String(len), end }, "end");
    return { start: s, end, len: len != null ? String(len) : r.len };
  }
  const l = String(len ?? 60);
  const r = relink({ start: s, len: l, end: "" }, "len");
  return { start: s, len: l, end: r.error ? "" : r.end };
}

export function timeFieldHtml({ attr, start, end, len, allowEmptyStart = false, disabled = false, note = "" }) {
  const v = initial({ start, end, len });
  const d = disabled ? " disabled" : "";
  const inp = (key, cls, label, value, extra = "") =>
    `<input class="in ${cls}" data-${attr}="${key}" value="${esc(value)}" aria-label="${label}" autocomplete="off"${extra}${d}>`;
  const btn = (attrs, text, label) => `<button type="button" class="btn sm tf-btn" ${attrs} aria-label="${label}"${d}>${text}</button>`;
  return `<div class="tfield" data-tfattr="${esc(attr)}"${allowEmptyStart ? " data-tf-optstart" : ""}>` +
    `<span class="tf-row">${inp("start", "tf-clock", "開始", v.start, ' inputmode="numeric" placeholder="9:30"')}` +
    `<span class="tf-sep">開始</span>` +
    `<span class="tf-len">${btn('data-tf-step="-1"', "−", "長さを 15 分短く")}${inp("len", "tf-lenin", "長さ（分）", v.len, ' placeholder="90"')}${btn('data-tf-step="1"', "＋", "長さを 15 分長く")}<span class="tf-sep">分</span></span>` +
    `<span class="tf-sep">〜</span>${inp("end", "tf-clock", "終了", v.end, ' inputmode="numeric" placeholder="11:00"')}</span>` +
    `<span class="tf-chips">${LEN_CHIPS.map((m) => btn(`data-tf-chip="${m}"`, m === 60 ? "1h" : m === 90 ? "1.5h" : m === 120 ? "2h" : `${m}分`, `長さを ${m} 分にする`)).join("")}</span>` +
    `<span class="tf-err" data-tf-err role="alert"></span>` +
    (note ? `<span class="note tf-note">${esc(note)}</span>` : "") +
    `</div>`;
}

// ---- DOM（薄い部分）----
const KEYS = ["start", "len", "end"];
const field = (box, key) => box.querySelector(`[data-${box.dataset.tfattr}="${key}"]`);
const readBox = (box) => Object.fromEntries(KEYS.map((k) => [k, field(box, k).value]));
const optStart = (box) => box.hasAttribute("data-tf-optstart");

/** 値を書き込む欄。入力中の欄（skip）は、打っている文字を上書きしないため除く。ボタン（skip なし）は全部書く */
export const writeTargets = (skip) => KEYS.filter((k) => k !== skip);

/** 欄の value と tf-err の文字だけを書き換える（描き直さない。フォーカスを保つ）。invalid は aria-invalid を付ける欄 */
function show(box, { values, error }, skip, invalid) {
  const targets = writeTargets(skip);
  for (const k of KEYS) {
    const el = field(box, k);
    if (targets.includes(k) && el.value !== values[k]) el.value = values[k];
    if (k === invalid && error) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }
  box.querySelector("[data-tf-err]").textContent = error ?? "";
}

export function readTimeField(boxEl, attr) {
  const ok = boxEl.dataset.tfattr === attr;
  const box = ok ? boxEl : boxEl.querySelector(`.tfield[data-tfattr="${attr}"]`);
  return readValues(readBox(box), { allowEmptyStart: optStart(box) });
}

export function installTimeFields(root) {
  if (root.__tfInstalled) return;
  root.__tfInstalled = true;
  const keyOf = (el, box) => KEYS.find((k) => el.getAttribute(`data-${box.dataset.tfattr}`) === k);
  root.addEventListener("input", (e) => {
    const box = e.target.closest?.(".tfield");
    const key = box && keyOf(e.target, box);
    if (key) show(box, applyEdit(readBox(box), key, { allowEmptyStart: optStart(box) }), key, key);
  });
  root.addEventListener("change", (e) => {
    const box = e.target.closest?.(".tfield");
    const key = box && keyOf(e.target, box);
    if (key !== "start" && key !== "end") return;
    const n = parseClock(e.target.value);
    if (n && n !== e.target.value) e.target.value = n;
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-tf-step],[data-tf-chip]");
    const box = b?.closest(".tfield");
    if (!box || b.disabled) return;
    const vals = readBox(box);
    const r = b.hasAttribute("data-tf-step") ? applyStep(normalizeClocks(vals), +b.dataset.tfStep) : applyChip(normalizeClocks(vals), +b.dataset.tfChip);
    show(box, r, null, "len");
  });
}
