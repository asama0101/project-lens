// 入力欄の時刻の部品（開始・長さ・終了と、長さのボタン）の画面とイベント。連動の計算は core/timefield.js。
// 値の変換は純関数（applyEdit・applyStep・applyChip・readValues）に置き、DOM の部分は薄く保つ。
import { esc } from "./common.js";
import { parseClock, parseLength, stepLength, relink, LEN_CHIPS } from "../core/timefield.js";
import { toMin } from "../core/dates.js";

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

// ---- 実績の結果のバー（軸 8:00〜20:00 で固定。予定を破線、実績を実線）----
const AX0 = 8 * 60, AX1 = 20 * 60;
const pct = (m) => Math.min(100, Math.max(0, ((m - AX0) / (AX1 - AX0)) * 100));
const hm = (t) => String(+t.slice(0, 2)) + t.slice(2); // 07:00 → 7:00

/** バーの 1 行。軸の外は、端に「◀ 7:00」「21:00 ▶」の印を出す */
function barRow(label, cls, span) {
  const s = toMin(span.start), e = toMin(span.end), l = pct(s), r = pct(e);
  return `<div class="acbar-row"><span class="acbar-lb">${label}</span><span class="acbar-track">` +
    `<i class="acbar-seg ${cls}" style="left:${l.toFixed(2)}%;width:${Math.max(r - l, 0.8).toFixed(2)}%"></i>` +
    (s < AX0 ? `<b class="acbar-out l">◀ ${hm(span.start)}</b>` : "") + (e > AX1 ? `<b class="acbar-out r">${hm(span.end)} ▶</b>` : "") +
    `</span></div>`;
}

/** 結果のバーと差の文。plan・act は { start, end }（"HH:MM"）。入力の値が正しいときだけ呼ぶ */
export function actualBarHtml({ plan, act }) {
  const len = toMin(act.end) - toMin(act.start), diff = len - (toMin(plan.end) - toMin(plan.start));
  const cmp = diff === 0 ? "長さは同じ" : `予定より ${Math.abs(diff)} 分${diff > 0 ? "長い" : "短い"}`;
  const ticks = [8, 10, 12, 14, 16, 18, 20].map((h) => `<span style="left:${pct(h * 60).toFixed(2)}%">${h}</span>`).join("");
  return `<div class="acbar" role="img" aria-label="予定と実績の長さの比べ"><div class="acbar-axis">${ticks}</div>${barRow("予定", "plan", plan)}${barRow("実績", "act", act)}</div>` +
    `<div class="acsum">${esc(act.start)} → ${esc(act.end)}（${len} 分） ・ ${cmp}</div>`;
}

/** 実績の入力欄（.actform）のバーを、いまの入力の値で描き直す。値が正しくない・空のときは消す */
export function updateActualBar(form) {
  const wrap = form.querySelector("[data-acbar]");
  if (!wrap) return;
  const r = readTimeField(form, "ac");
  wrap.innerHTML = r.error || !r.start || !r.end ? "" : actualBarHtml({ plan: { start: wrap.dataset.planStart, end: wrap.dataset.planEnd }, act: { start: r.start, end: r.end } });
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
  const form = box.closest(".actform");
  if (form) updateActualBar(form);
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
    field(box, "len").dispatchEvent(new Event("change", { bubbles: true })); // 値を書いたことを、下書きの保存（app.js の change の処理）へ知らせる
  });
}
