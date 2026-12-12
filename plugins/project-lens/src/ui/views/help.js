// 「使い方」の窓（<dialog id="helppop">）の中身。<dialog> 自身は index.html にある。文面と図は固定で、データを読まない。
// 図は、色を CSS の変数（theme.css の #helppop .hf-*）で決める。明るい配色・暗い配色のどちらでも読める。

const MARKERS =
  `<defs><marker id="hf-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" class="hf-ah"/></marker>` +
  `<marker id="hf-ah-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" class="hf-ah-red"/></marker></defs>`;
const fig = (label, h, body) => `<svg class="hf" role="img" aria-label="${label}" viewBox="0 0 600 ${h}">${MARKERS}${body}</svg>`;
const box = (x, y, w, h, l1, l2, cls = "") =>
  `<rect class="hf-box ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>` +
  `<text class="hf-t" x="${x + 10}" y="${y + (l2 ? 18 : h / 2 + 4)}">${l1}</text>` +
  (l2 ? `<text class="hf-m" x="${x + 10}" y="${y + 34}">${l2}</text>` : "");

// 図 1: 提案書を、作成・提出（返事待ち）・返事後の対応の 3 つのタスクに分ける
const FIG_SPLIT = fig("提案書を、作成・提出（返事待ち）・返事後の対応の 3 つのタスクに分ける図。作成の中の小作業はチェックリストにする", 190,
  `<text class="hf-m" x="10" y="16">1 つにまとめると</text>` +
  `<rect class="hf-box hf-dash" x="10" y="24" width="580" height="30" rx="6"/>` +
  `<text class="hf-t" x="20" y="44">提案書（作成から返事後の対応まで 1 つ）… 返事待ちで止まり、いつ終わるのか分かりにくい</text>` +
  `<text class="hf-m" x="10" y="80">分けると</text>` +
  box(10, 88, 170, 44, "作成", "To Do・提出の前日まで") +
  box(215, 88, 170, 44, "提出", "To Do → 出したら Waiting", "hf-wait") +
  box(420, 88, 170, 44, "返事後の修正", "To Do・返事が来てから") +
  `<path class="hf-ln" d="M180 110H213" marker-end="url(#hf-ah)"/><path class="hf-ln" d="M385 110H418" marker-end="url(#hf-ah)"/>` +
  `<text class="hf-t" x="10" y="156">□ 構成案　□ 初稿　□ 見積の確認</text>` +
  `<text class="hf-m" x="10" y="176">同じ日の小作業は、作成のチェックリストに</text>` +
  `<text class="hf-m" x="590" y="176" text-anchor="end">3 つは中項目「A 社提案」で束ねる</text>`);

// 図 2: 開始日が、週の候補に載る条件（今日は水曜の週）
const DAYS = ["月", "火", "水", "木", "金", "土", "日"];
const FIG_START = fig("開始日と週の候補の図。今日が水曜の週で、開始日が金曜の To Do は今週に開始に載る。開始日が前の週の To Do は開始日を過ぎていますで載る。In Progress は開始日だけでは載らない", 190,
  `<rect class="hf-today" x="312" y="22" width="56" height="142"/>` +
  DAYS.map((d, i) => `<text class="hf-m" x="${228 + 56 * i}" y="16" text-anchor="middle">${d}</text>`).join("") +
  `<text class="hf-m" x="340" y="180" text-anchor="middle">今日</text>` +
  `<text class="hf-t" x="10" y="48">To Do・開始が金曜</text><text class="hf-ok" x="10" y="64">→ 今週に開始（開始 M/D）</text>` +
  `<rect class="hf-bar" x="424" y="34" width="168" height="24" rx="4"/><text class="hf-t" x="432" y="50">開始</text>` +
  `<text class="hf-t" x="10" y="92">To Do・開始が前の週</text><text class="hf-ok" x="10" y="108">→ 開始日を過ぎています</text>` +
  `<rect class="hf-bar" x="200" y="78" width="280" height="24" rx="4"/><text class="hf-t" x="208" y="94">◀ 前の週から　開始日を過ぎた</text>` +
  `<text class="hf-t" x="10" y="136">In Progress・開始が前の週</text><text class="hf-m" x="10" y="152">→ 開始日だけでは載らない</text>` +
  `<rect class="hf-bar hf-dash" x="200" y="122" width="280" height="24" rx="4"/><text class="hf-m" x="208" y="138">◀ 前の週から</text>`);

// 図 3: かんばんの 4 列とカード
const COLS = [["To Do", ["構成案", "見積の確認"]], ["In Progress", ["初稿"]], ["Waiting", ["提出　待ち: A 社"]], ["Done（直近 14 日）", ["議事録"]]];
const FIG_KANBAN = fig("かんばんの図。To Do・In Progress・Waiting・Done の 4 列にカードが並ぶ。カードを別の列へドラッグすると状態が変わる", 176,
  COLS.map(([h, cards], i) => {
    const x = 10 + 148 * i;
    return `<rect class="hf-col" x="${x}" y="6" width="136" height="120" rx="6"/><text class="hf-t hf-b" x="${x + 8}" y="24">${h}</text>` +
      cards.map((c, j) => `<rect class="hf-box ${i === 2 ? "hf-wait" : ""}" x="${x + 8}" y="${34 + 40 * j}" width="120" height="32" rx="5"/><text class="hf-t" x="${x + 14}" y="${54 + 40 * j}">${c}</text>`).join("");
  }).join("") +
  `<text class="hf-m" x="10" y="146">カードを別の列へドラッグすると、状態が変わります。</text>` +
  `<text class="hf-m" x="10" y="164">Waiting・Done へは、待ち先などを確かめる窓が開き、確定するまで変わりません。</text>`);

// 図 4: クリティカルパス（日数の合計が最長の経路が赤）
const node = (x, y, n, d, red) => `<rect class="hf-box ${red ? "hf-red" : ""}" x="${x}" y="${y}" width="96" height="40" rx="6"/><text class="hf-t" x="${x + 10}" y="${y + 17}">${n}</text><text class="hf-m" x="${x + 10}" y="${y + 33}">${d} 日</text>`;
const FIG_CRIT = fig("クリティカルパスの図。A から B を通って D へ進む経路が合計 38 日で最長なので赤。C を通る経路は 23 日で赤にならない", 170,
  `<path class="hf-ln" d="M106 85L168 42" marker-end="url(#hf-ah)"/><path class="hf-ln" d="M106 85L168 128" marker-end="url(#hf-ah)"/>` +
  `<path class="hf-ln" d="M266 128L328 87" marker-end="url(#hf-ah)"/>` +
  `<path class="hf-ln hf-redln" d="M106 85L168 42" marker-end="url(#hf-ah-red)"/><path class="hf-ln hf-redln" d="M266 40L328 83" marker-end="url(#hf-ah-red)"/>` +
  node(10, 65, "A", 10, true) + node(170, 20, "B", 20, true) + node(170, 108, "C", 5, false) + node(330, 65, "D", 8, true) +
  `<text class="hf-t" x="450" y="50">赤い経路は、日数の</text><text class="hf-t" x="450" y="68">合計が最長のもの</text>` +
  `<text class="hf-t" x="450" y="96">A→B→D = 38 日</text><text class="hf-m" x="450" y="114">A→C→D = 23 日</text>`);

/** 「使い方」の窓の中身（タスクの分け方の目安・開始日と週の候補・かんばんとクリティカルパスの見方。各節に図つき） */
export const helpDialogHtml = () =>
  `<h2 id="helppop-title">使い方</h2><div class="help-body">` +
  `<h3>タスクの分け方の目安</h3>${FIG_SPLIT}<ul>` +
  `<li>返事を待つ・成果物（完了の時点）が別・期限が別なら、別のタスクにします。</li>` +
  `<li>同じ日に続ける小作業は、チェックリストにします（項目に期限は付けません）。</li>` +
  `<li>返事を待つ間は、そのタスクの状態を Waiting にして、待ち先と回答予定日を入れます。返事が来てからやる作業は、別のタスクにします。</li></ul>` +
  `<h3>開始日（実施したい日）と週の候補</h3>${FIG_START}<ul>` +
  `<li>開始日は、リスト・ガントのバー・編集の窓・タスク追加の窓で入れます。</li>` +
  `<li>未完了のタスクは、開始日の週の「今週に開始」に出ます。</li>` +
  `<li>開始日を過ぎた To Do は、今週以降に「開始日を過ぎています」で出ます。</li></ul>` +
  `<h3>かんばんとクリティカルパスの見方</h3>${FIG_KANBAN}<ul>` +
  `<li>かんばん: カードを別の列へドラッグすると、状態が変わります。Done は直近 14 日の分だけです。</li>` +
  `<li>かんばん: Waiting と Done へは、確認の窓で確定するまで変わりません。</li></ul>${FIG_CRIT}<ul>` +
  `<li>クリティカルパス: ガントの上の帯から開きます。赤は、所要日数の合計が最長の経路です。</li>` +
  `<li>クリティカルパス: 「完了・中止を隠す」をオンにしても、赤は変わりません。</li></ul></div>` +
  `<div class="ap-btns"><button class="btn" data-helpclose>閉じる</button></div>`;
