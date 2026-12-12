// クリティカルパスの窓（<dialog id="critpop">）の中身。前のタスクでつないだネットワーク図を SVG で描く。<dialog> 自身は index.html にある。
import { esc } from "../common.js";
import { criticalPath } from "../../core/critical.js";

const W = 150, H = 48, GAP_X = 70, GAP_Y = 24, PAD = 16; // ノードの幅・高さ、段の間隔、同じ段の行の間隔、図の余白
const isOff = (s) => s === "Done" || s === "Cancelled";
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 前のタスクの右端から、次のタスクの左端への折れ線（deps.js の depPath の考え方）。隣の段へは、次のタスクの手前で折れる。
 *  段を飛ぶ矢印は、途中の段のノードを横切らないよう、前のタスクの行のすぐ下の、行の間の隙間を通る */
const edgePath = (a, b) => {
  const y1 = a.y + H / 2, y2 = b.y + H / 2;
  if (b.x - a.x <= W + GAP_X) return `M${a.x + W},${y1} H${b.x - 12} V${y2} H${b.x - 1}`;
  return `M${a.x + W},${y1} H${a.x + W + 12} V${a.y + H + GAP_Y / 2} H${b.x - 12} V${y2} H${b.x - 1}`;
};

function svgHtml(nodes, edges) {
  const cols = [...new Set(nodes.map((n) => n.level))].sort((a, b) => a - b); // 描くノードの段を詰める
  const rows = new Map();
  const pos = new Map();
  for (const n of [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const c = cols.indexOf(n.level), r = rows.get(c) ?? 0;
    rows.set(c, r + 1);
    pos.set(n.id, { x: PAD + c * (W + GAP_X), y: PAD + r * (H + GAP_Y) });
  }
  const width = PAD * 2 + cols.length * W + (cols.length - 1) * GAP_X;
  const height = PAD * 2 + Math.max(...rows.values()) * H + (Math.max(...rows.values()) - 1) * GAP_Y;
  const status = new Map(nodes.map((n) => [n.id, n.status]));
  const lines = edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to), y = b.y + H / 2;
    const cls = `cp-edge${e.critical ? " cp-crit" : ""}${status.get(e.from) === "Cancelled" || status.get(e.to) === "Cancelled" ? " cp-done" : ""}`;
    return `<path class="${cls}" data-cpedge="${esc(`${e.from}>${e.to}`)}" d="${edgePath(a, b)}"/><polygon class="${cls}" points="${b.x - 1},${y} ${b.x - 9},${y - 4.5} ${b.x - 9},${y + 4.5}"/>`;
  }).join("");
  const boxes = nodes.map((n) => {
    const { x, y } = pos.get(n.id);
    const cls = `cp-node${n.critical ? " cp-crit" : ""}${isOff(n.status) ? " cp-done" : ""}`;
    return `<g class="${cls}" data-cpnode="${esc(n.id)}"><title>${esc(`${n.id} ${n.title}（${n.status}・${n.days} 日）`)}</title><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="6"/><text x="${x + 8}" y="${y + 19}">${esc(n.id)} ・ ${n.days} 日</text><text class="cp-title" x="${x + 8}" y="${y + 38}">${esc(cut(n.title, 11))}</text></g>`;
  }).join("");
  return `<svg class="cp-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="前のタスクでつないだネットワーク図">${lines}${boxes}</svg>`;
}

/** 窓の中身。pid のプロジェクトの図。hide なら Done・Cancelled のノードとそれに触れる辺を描かない（赤の判定と日数は、隠す前の全体のまま） */
export function criticalDialogHtml(data, { pid, hide }) {
  const { nodes, edges, total } = criticalPath(data, pid);
  const shown = hide ? nodes.filter((n) => !isOff(n.status)) : nodes;
  const ids = new Set(shown.map((n) => n.id));
  const opts = data.projects.map((p) => `<option value="${esc(p.id)}"${p.id === pid ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  const head = `<h2 id="critpop-title">クリティカルパス${nodes.length ? `: ${total} 日` : ""}</h2>`;
  const bar = `<div class="cp-bar"><select class="in" data-critproj aria-label="プロジェクト">${opts}</select><label><input type="checkbox" data-crithide${hide ? " checked" : ""}> 完了・中止を隠す</label><button class="btn" data-critclose>閉じる</button></div>`;
  if (!nodes.length) return `${head}${bar}<p class="muted">前のタスクでつながるタスクがありません。</p>`;
  const note = `<p class="note">赤: 所要日数（ガントのバーの長さ）の合計がいちばん長い経路。破線・淡色は Done・Cancelled。</p>`;
  const body = shown.length ? `<div class="cp-scroll">${svgHtml(shown, edges.filter((e) => ids.has(e.from) && ids.has(e.to)))}</div>` : `<p class="muted">描くタスクがありません（すべて完了・中止）。</p>`;
  return `${head}${bar}${note}${body}`;
}
