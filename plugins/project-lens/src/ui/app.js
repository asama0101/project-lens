// ダッシュボード本体: 状態の保持、描画、保存、イベントの結線。判断ロジックは src/core、見た目は src/ui/views、データ編集は src/ui/edit.js。
const store = createPairStore();
const params = new URLSearchParams(location.search);
// ?today=2026-10-20&time=10:15 で「現在」を固定できる(デモ・動作確認用)
const clock = () => (params.get("today") ? { date: params.get("today"), time: params.get("time") ?? "10:15" } : nowLocal());

const wlInit = () => ({ open: [], edit: null, fix: null, add: null, other: null, mtg: null }); // 稼働の「タスク」の表の状態 S.wlEdit の初期値
const S = {
  data: null, openError: "",
  startup: loadStartup(), screen: loadStartup() === "schedule" ? "schedule" : loadScreen(),
  filter: "all", gwin: "m6", tq: "", tstatus: "", // 文字・状態の絞り込み（メモリのみ。保存しない）
  pendingWait: null, pendingDone: null, ckKept: new Set(), pendingClose: [], closeNew: false, // pendingClose: プロジェクトの完了の確認の待ち行列（[{ projectId, to }]。先頭だけを出す。画面の中だけ）
  checkOpen: new Set(), sel: new Set(), selKey: "", bk: { status: "Done", days: "3", date: "", project: "" },
  sview: "day", sdate: clock().date, fileInfo: null, chosenFiles: null,
  prefs: loadPrefs(), settingsClosed: loadSettingsClosed(), tpop: null, projSort: false, addAt: null, msAdd: null, folded: new Set(), // folded: 畳んだ見出しの foldKey（メモリのみ。ガントとリストで共有。読み込み・読み直しで既定から作り直す）
   last: null, ruleError: "", kbProj: "all", // kbProj: かんばんのプロジェクトの絞り込み（"all"・プロジェクト ID・"none"。メモリのみ）
  ib: { open: false, text: loadInboxDraft(), projectId: "", replies: {}, reasons: {}, causes: {}, picks: {} },
  wperiod: "day", wdate: clock().date, wlEdit: wlInit(), // wlEdit: 稼働の「タスク」の表の、▸ で開いているタスクの ID（open）と、実績の編集の途中の状態（メモリのみ。期間・日を動かす・稼働を離れると初期値へ）
  todoWeek: mondayOf(clock().date), tdPlan: null, tdChase: null, rtOpen: null, bulkAct: false, actFix: null, mtgSet: null, mtgSkipped: new Set(), askSwitch: null, wkDay: null, wkPlanOff: false, cgOpen: new Map(), dueMore: false, cardDraft: null, cardFrom: null, // cardDraft: 日表示の浮かぶカードの入力途中の値 { key, date, start, len, end }（描き直しをまたいで保つ。key はカードの data-cardfor）。cardFrom: カードを開いたボタンのセレクタ（閉じたらフォーカスを戻す。週表示は null）。actFix: 「実績修正」を開いている枠の id か "m:<会議 ID>"。mtgSet: 「会議の設定」を開いている会議 ID。mtgSkipped: 「参加しない」を押した直後の会議 ID（設定が切でも行を残す。日付の移動・読み直しで消す）（いずれもメモリのみ）。スケジュールの右の列の候補の週（月曜日。カレンダーの表示週が変わると、その週に付いて動く）・「今日へ」の入力欄（{ key: タスクの id, start, minutes }）・催促の入力欄 tdChase（{ key, mode, days, party, expected }。「今日へ」とは同時に開かない）。rtOpen は「予定変更」の入力欄（週表示は行の中、日表示は浮かぶカード）を開いている枠の id（メモリのみ）。askSwitch: 切り替えの確認 { target, slotId, floored }（上の固定の段の、操作の行の下に出す。メモリのみ）。cgOpen: 日表示の右の列の候補の組・登録済み・完了の開閉（Map<"overdue"|"due"|"start"|"scheduled"|"regd"|"done", boolean>。覚えが無い組は、先頭の組だけ開く。日・週を移しても保ち、ファイルを開き直すと戻る。personal.json には書かない。メモリのみ）。wkDay: 週表示で選んだ日（カレンダーのブロックを押した日。clearSel には入れない。メモリのみ）
};
const $ = (id) => document.getElementById(id);
const view = $("view");
const memopop = $("memopop"); // プロジェクトのメモの窓（addpop と同じく #view の外）
const helppop = $("helppop"); // 「使い方」の窓（#view の外）
const critpop = $("critpop"); // クリティカルパスの窓（#view の外）。状態は S.crit = { pid, hide }
const addpop = $("addpop"); // 「＋ 追加」の窓。#view の外にあるので、view にだけ付けた入力の処理は、同じ関数を addpop にも付ける

/** 通知で言うタスクの名前（件名）。スケジュールでも出る通知は、ID でなく件名で言う */
const taskTitle = (id) => S.data.tasks.find((t) => t.id === id)?.title ?? id;

/** プロジェクトを完了にしたときの通知。「すべて」から消えるので、戻し方を書く（選択中なら消えないが、同じ文言） */
const CLOSED_MS = 8000; // closedMsg は長いので、既定（3.2 秒）より長く出す
const closedMsg = (name, to) => `「${name}」を${to}にしました。見るには「完了を表示」を押すか、プロジェクトの選択で ${name} を選んでください`;

/** ms: 表示時間（省略は 3.2 秒）。長い通知（一括操作の除外の報告）は、読み切れる長さを渡す */
function toast(msg, ms = 3200, action = null) {
  const t = $("toast");
  t.textContent = msg;
  t.querySelector(".toast-act")?.remove(); // 前のボタンは残さない
  if (action) {
    const b = document.createElement("button");
    b.className = "toast-act"; b.textContent = action.label;
    b.addEventListener("click", () => { t.hidden = true; clearTimeout(toast.h); action.run(); });
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- 描画 ---------- */
/** 開始画面の、まだ開いていないファイルごとの案内と選ぶボタン */
const PICK = {
  shared: `<p><b>共有ファイルを選んでください。</b>プロジェクトとタスク（<code>/project-lens:init</code> が作った <code>.project-lens/data.json</code>）です。</p><button class="btn" data-open="shared">共有ファイルを選ぶ</button>`,
  personal: `<p><b>個人ファイルを選んでください。</b>自分の作業枠・予定・休み（既定は <code>.project-lens/personal.json</code>）です。</p><button class="btn" data-open="personal">個人ファイルを選ぶ</button>`,
};
function startScreen() {
  const canPick = typeof window.showOpenFilePicker === "function";
  const miss = store.missing();
  const names = miss.map((w) => S.last?.[w]?.name).filter(Boolean); // 前回のファイルを開くは、足りない方に記憶があるときだけ
  const errs = miss.map((w) => S.last?.[w]?.error).filter(Boolean);
  return `<section class="panel"><h2>データファイルを開いてください</h2>
    <p>共有ファイル（data.json）と個人ファイル（personal.json）の 2 つを選ぶと、画面が開きます。</p>
    ${canPick ? `${names.length ? `<p><button class="btn primary" data-reopen>前回のファイル（${esc(names.join("・"))}）を開く</button></p>` : ""}${miss.map((w) => PICK[w]).join("")}${miss.length === 1 ? `<p class="note">${miss[0] === "shared" ? "個人" : "共有"}ファイルは選びました。</p>` : ""}${errs.length ? `<p class="note">前回のファイルの記憶を読めませんでした（${esc(errs[0])}）。毎回ファイルを選ぶ必要があります。</p>` : ""}`
      : `<p class="note">このブラウザはファイルへの直接保存に対応していません。読み込みだけできます。共有ファイルと個人ファイルを、一度に 2 つ選んでください。変更したときは、画面上部の「JSON を書き出す」で、2 つのファイルを保存してください(Edge か Chrome なら直接保存できます)。</p><input type="file" multiple accept=".json,application/json" data-fileinput aria-label="共有ファイルと個人ファイルを選ぶ">`}
    ${S.openError ? `<p class="ask" style="max-width:none" role="alert">${esc(S.openError)}</p>` : ""}</section>`;
}

/** 押した時点の画面のマイルストーン（{ name, date }）。保存の競合で当て直すとき、位置がずれても別のものに当たらないよう、編集に渡す。 */
const msKey = (pid, i) => { const m = S.data.projects.find((p) => p.id === pid)?.milestones?.[i]; return m ? { name: m.name, date: m.date } : null; };

const scheduleOpts = () => ({ view: S.sview, date: S.sdate, now: clock(), tpop: S.tpop, pendingWait: S.pendingWait, showSkipped: S.prefs.showSkipped, showDue: S.prefs.showDue, pendingDone: S.pendingDone, dueMore: S.dueMore, askSwitch: S.askSwitch, bulkAct: S.bulkAct, wkDay: S.wkDay, wkPlanOff: S.wkPlanOff, side: { week: S.todoWeek, plan: S.tdPlan, chase: S.tdChase, retime: S.rtOpen, actFix: S.actFix, mtgSet: S.mtgSet, mtgSkipped: S.mtgSkipped, cardDraft: S.cardDraft, cgOpen: S.cgOpen } });

function renderBody() {
  const { date: today } = clock();
  if (!S.data) return startScreen();
  if (S.screen !== "list") S.sel.clear(); // 一括操作の選択は、画面が変わると外れる（list → 別の画面 → list で残さない）
  if (S.screen === "gantt" || S.screen === "list") {
    // リストの一括操作の選択は、画面・絞り込み（プロジェクト・文字・状態）が変わったら外す。消えたタスクも外す（隠れた行を、気づかずに変えない）
    const key = S.screen === "list" ? [S.filter, S.tq, S.tstatus].join("|") : "";
    if (S.selKey !== key) { S.sel.clear(); S.selKey = key; }
    for (const id of [...S.sel]) if (!S.data.tasks.some((t) => t.id === id)) S.sel.delete(id);
    return renderProjects(S.data, today, { filter: S.filter, view: S.screen, window: S.gwin, hideDone: S.prefs.hideDone, showClosed: S.prefs.showClosed, q: S.tq, status: S.tstatus, pendingWait: S.pendingWait, pendingDone: S.pendingDone, checkOpen: S.checkOpen, addAt: S.addAt, msAdd: S.msAdd, folded: S.folded, tpop: S.screen === "gantt" ? S.tpop : null, projSort: S.projSort, now: clock(), sel: S.sel, bk: S.bk });
  }
  if (S.screen === "kanban") return renderKanban(S.data, today, { proj: S.kbProj, tpop: S.tpop, pendingWait: S.pendingWait, pendingDone: S.pendingDone });
  if (S.screen === "settings") return renderSettings(S.data, today, { ruleError: S.ruleError, closed: S.settingsClosed, startup: S.startup });
  if (S.screen === "workload") return renderWorkload(S.data, today, { period: S.wperiod, date: S.wdate, now: clock(), wl: S.wlEdit });
  return renderSchedule(S.data, today, scheduleOpts());
}

/** ガントの編集の窓を、クリックした位置の近くに置く(画面の端に収める) */
function placeTaskPop() {
  const pop = view.querySelector("[data-tpop]");
  if (!pop || !S.tpop) return;
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(8, Math.min(S.tpop.x + 10, innerWidth - r.width - 8))}px`;
  pop.style.top = `${Math.max(8, Math.min(S.tpop.y + 10, innerHeight - r.height - 64))}px`; // 下端の「Claude Code に依頼する」の帯に重ならないよう、下を空ける
}
function openTaskPop(id, x, y) {
  if (S.tpop && S.tpop.id !== id) closeTaskPop(); // 別のタスクの窓へ切り替えるとき、前のタスクの確認を捨てる
  S.tpop = { id, x, y };
  S.focusSel = '[data-tpop] [data-f="title"]';
  render();
}
/** 編集の窓を閉じる。窓の中に出していた、そのタスクの確認（待ち先の入力・Done の確認）も捨てる（かんばんのドラッグで開いた窓を閉じたら、カードは元の列のまま） */
function closeTaskPop() {
  const id = S.tpop?.id;
  S.tpop = null;
  if (S.pendingWait === id) S.pendingWait = null;
  if (S.pendingDone?.id === id) S.pendingDone = null;
}

/** マイルストーンの段と、待ちラベルの折り返しを決め直してから（行の高さが変わるため）、前のタスクの線を、画面にあるすべてのガント本体に引き直す */
function drawAllDeps() {
  const bodies = view.querySelectorAll(".gbody");
  layoutMilestones(bodies);
  layoutWaitLabels(bodies);
  drawDeps(bodies);
}

let lastCalWeek = mondayOf(S.sdate); // 前の描き直しのカレンダーの表示週（月曜日）。変わったら、右の列の候補の週（S.todoWeek）を合わせる
let savedScreen = S.screen; // 最後に保存したタブ。経路ごとには書かず、描き直しの入口で、変わったときだけ書く
/** true のあいだに呼ばれた render は、リストなら、直した行だけを差し替える（apply の rows）。render が終わると、必ず戻す */
let patchRowsOnce = false;
/** 直前の描き直しの画面（screen）と、その HTML。行の差し替えの比べ元。ほかの処理が #view の中身を足した・書き換えたときは null（次は全体を描き直す） */
let lastRender = null;
function render() {
  hideTip();
  disarmDel();
  if (S.screen !== savedScreen) { savedScreen = S.screen; saveScreen(S.screen); }
  sync.rendered(); // 読み直しで待たせた描き直しは、この描き直しで済む
  if (S.tpop && !S.data.tasks.some((t) => t.id === S.tpop.id)) closeTaskPop(); // 読み直しで対象のタスクが消えたら、窓も閉じる
  if (S.projSort && S.screen !== "gantt" && S.screen !== "list") S.projSort = false; // プロジェクトの並べ替えの窓は、ガント・リストにだけ出す（メモリのみ）
  if (S.screen !== "workload") S.wlEdit = wlInit(); // 稼働の実績の編集の状態は、稼働を離れたら初期値へ
  if (S.screen === "workload" && S.data) { // 読み直し・実績を外したあとで、開いている一覧・編集の対象が表から消えたら外す（自分の保存・外すは wlAfterEdit が先に直す）。編集中の実績・足す対象が見つからなくなったときだけ知らせる
    try {
      const r = reconcileWl(S.data, S.wlEdit, periodRange(S.wperiod, S.wdate), { today: clock().date });
      S.wlEdit = r.wl;
      if (r.dropped) toast("編集中の内容が見つからないため、未保存の入力を捨てました");
    } catch { /* 手で直した時刻の誤りなどで計算できない。止めずに、このあとの renderBody が、理由つきで案内する（下の try） */ }
  }
  if (S.bulkAct && S.screen !== "schedule") S.bulkAct = false; // 今日の未確認をまとめて実績にする確認は、スケジュールでだけ出す
  if (S.actFix && (S.screen !== "schedule" || (S.actFix.startsWith("m:") ? !S.data.events?.some((m) => `m:${m.id}` === S.actFix) : !allSessions(S.data).some((x) => x.id === S.actFix && (x.kind === "actual" || x.actual))))) S.actFix = null; // 「実績修正」の欄は、その枠（実績のある枠）か会議があるうちだけ。読み直し・実績を外したあとで無くなったら閉じる
  if (S.mtgSet && (S.screen !== "schedule" || !S.data.events?.some((m) => m.id === S.mtgSet))) S.mtgSet = null; // 「会議の設定」は、その会議があるうちだけ
  if (S.askSwitch && (S.screen !== "schedule" || !S.data?.running || !canStart(S.data, S.askSwitch.target, clock()).ok || !switchPreview(S.data, S.askSwitch.target, S.askSwitch.floored).canSwitch)) S.askSwitch = null; // 切り替えの確認は、読み直しなどで成り立たなくなったら（作業中が無い・前の作業を終了できない・次を開始できない）捨てる
  if (S.tdPlan && !S.data?.tasks.some((t) => t.id === S.tdPlan.key)) S.tdPlan = null; // 「今日へ」の入力欄も同じ
  if (S.rtOpen && (S.screen !== "schedule" || !allSessions(S.data).some((s) => s.id === S.rtOpen))) S.rtOpen = null; // 「予定変更」のその場入力（週表示は行の中、日表示は浮かぶカード）は、スケジュールにだけある。枠が無くなったら（削除・読み直し）閉じる
  if (S.tdChase && !chaseTasks(S.data, clock().date).some((r) => r.task.id === S.tdChase.key)) S.tdChase = null; // 催促の入力欄は、そのタスクが催促の対象でなくなったら（保存・読み直し・状態の変更）閉じる
  const calWeek = mondayOf(S.sdate); if (calWeek !== lastCalWeek) { lastCalWeek = calWeek; S.todoWeek = calWeek; } // カレンダーの週を動かしたら、候補もその週にする（右の列の ← → 今週は、候補の週だけを動かす）
  if (!S.wkDay || mondayOf(S.wkDay) !== calWeek) S.wkDay = mondayOf(clock().date) === calWeek ? clock().date : calWeek; // 週表示で選んだ日は、見ている週の中にあるかぎり保つ（描き直し・読み直し・日表示との行き来）。週が変わったときだけ、今日（週に今日が無ければ月曜）に選び直す
  dropLockedStates(); dropStaleAsk();
  if (!cardKey()) S.cardDraft = S.cardFrom = null; // 枠が消えて閉じた（削除・読み直し）カードの下書きと戻り先は、残さない
  const c = clock();
  $("todaylabel").textContent = `${c.date.replace(/-/g, "/")}(${wdJa(c.date)})`;
  document.querySelectorAll("nav [role=tab]").forEach((b) => b.setAttribute("aria-selected", String(b.id === "tab-" + S.screen)));
  $("filebar").innerHTML = S.data ? `<div class="menu" id="addmenu"><button class="btn primary" data-addmenu aria-haspopup="menu" aria-expanded="false" title="タスク・プロジェクトを追加します">＋ 追加 ▾</button><div class="pop" role="menu"><button role="menuitem" data-addpop="task">タスク追加</button><button role="menuitem" data-addpop="project">プロジェクトを追加</button></div></div><button class="btn" data-refresh title="ファイルを読み直します(Claude Code などが更新した内容を反映)">更新</button>${renderFileChips(S.data, fileInfo(), S.fileInfo)}<button class="btn" data-download title="いまの内容を、data.json・personal.json として保存します（編集の前に取る控え。あとから押しても、誤操作のあとの内容になります）">JSON を書き出す</button>` : "";
  placeFileInfo();
  renderBar();
  // ガントの横スクロール位置(全プロジェクトで同じ)とページの縦の位置は、編集で描き直しても保つ(表示期間・絞り込みなどを変えたときだけ今日の位置へ戻す)。
  // 描き直しの間、ページが縮んで scrollY が飛ばないよう、#view の高さを保つ
  const prevCount = view.querySelectorAll(".gscroll").length;
  const calTop = S.screen === "schedule" ? view.querySelector("#calslot")?.getBoundingClientRect().top : null; // スケジュールは、カレンダーの画面上の位置を保つ（上の入力欄が開閉しても、押した枠が動かない）
  const prevLeft = view.querySelector(".gscroll")?.scrollLeft ?? 0, prevY = window.scrollY, prevX = window.scrollX;
  const tblLeft = [...view.querySelectorAll(".tscroll")].map((c) => c.scrollLeft); // リストの表の横の位置（描き直しても保つ。削除・繰り返しなどの編集で頭に戻らない）
  const wkTop = view.querySelector(".cal.wk")?.scrollTop; // 週表示のカレンダーの枠の中の縦の位置（描き直しても保つ。ブロックを動かしても戻らない）
  const tlLeft = view.querySelector(".tl-scroll")?.scrollLeft; // 日表示の時間軸の横の位置（重なる枠の列が多い日。開始・終了・ドラッグで描き直しても戻らない）
  view.style.minHeight = `${view.offsetHeight}px`;
  const keepFocus = focusSelector(document.activeElement);
  const fromRb = !!document.activeElement?.closest?.(".rb-card"); // 作業中の帯の浮かぶカード（待ち先・Done の確認）の中の保存・キャンセルで閉じたら、状態の選択へフォーカスを戻す
  const card = view.querySelector(".tlcard"); if (card && card.dataset.cardfor === cardKey()) S.cardDraft = readCardDraft(card); // 日表示の浮かぶカードの入力途中の値を、作り直す前に写す（読み直しの描き直しでも消さない）
  const patchRows = patchRowsOnce; patchRowsOnce = false;
  try {
    const html = renderBody();
    const patches = patchRows && S.screen === "list" && lastRender?.screen === "list" && !S.pendingClose.length ? rowPatches(lastRender.html, html) : null;
    if (!(patches && applyRowPatches(view, patches))) view.innerHTML = html;
    lastRender = { screen: S.screen, html };
  } catch (e) {
    lastRender = null; // 手で直した日付の不正などで、描けない。固まらせず、理由と検証の結果（バナー）を出す
    view.innerHTML = `<section class="panel"><h2>画面を描けません</h2><p class="ask" style="max-width:none" role="alert">${esc(e.message)}</p><p>データファイル（data.json・personal.json）を直してから、このページを再読み込みしてください。</p></section>`;
    refreshBanner();
  }
  if (fromRb && !S.focusSel && !view.querySelector(".rb-card")) S.focusSel = '.rb [data-f="status"]';
  const pcProject = S.pendingClose[0] && S.data.projects.find((p) => p.id === S.pendingClose[0].projectId);
  if (pcProject) { view.insertAdjacentHTML("afterbegin", projectCloseAskHtml(S.pendingClose[0], pcProject.name)); lastRender = null; } // 読み直しでプロジェクトが消えていたら、確認は出さない
  if (keepFocus && !S.focusSel) view.querySelector(keepFocus)?.focus();
  const bars = [...view.querySelectorAll(".gscroll")];
  const reset = S.resetScroll;
  if (S.resetScroll || !prevCount || !bars.length) scrollToday(false); // 枠の数が変わっても(完了したタスクを隠すなど)、位置は保つ
  else bars.forEach((c) => { c.scrollLeft = prevLeft; });
  S.resetScroll = false;
  if (S.focusSel) {
    let el = null;
    try { el = view.querySelector(S.focusSel); } catch { /* 不正なセレクタは無視 */ }
    S.focusSel = null;
    if (el) { el.focus(); el.select?.(); }
  }
  view.querySelectorAll(".tscroll").forEach((c, i) => { c.scrollLeft = tblLeft[i] ?? 0; });
  window.scrollTo(prevX, prevY); view.style.minHeight = "";
  syncSticky();
  const wk = view.querySelector(".cal.wk"), morning = reset || (wkTop == null) !== !wk; // 画面を開いたときと、日表示・週表示を切り替えたとき（枠の有無が変わる）は、08:00 へ
  if (wk && wkTop != null) wk.scrollTop = wkTop;
  const tls = view.querySelector(".tl-scroll"); if (tls && tlLeft) tls.scrollLeft = tlLeft;
  if (morning && S.screen === "schedule") scrollToMorning();
  else if (calTop != null && S.screen === "schedule") { const nt = view.querySelector("#calslot")?.getBoundingClientRect().top; if (nt != null) window.scrollBy(0, nt - calTop); }
  drawAllDeps();
  placeTaskPop();
  placeTlCard();
  updateBelow();
  if (S.hlId) {
    const row = view.querySelector(`[data-row="${CSS.escape(S.hlId)}"]`);
    S.hlId = null;
    if (row) { row.classList.add("hl"); row.scrollIntoView({ block: "center" }); setTimeout(() => row.classList.remove("hl"), 2200); }
  }
  if (S.closeNew) { S.closeNew = false; window.scrollTo(0, 0); } // プロジェクトの完了の確認を積んだら、画面の先頭に出した確認が見えるよう、ページの先頭へ戻す（描き直しの最後。スケジュールの位置の調整より後）
}

/** 描き直しの前後でフォーカスを保つための、入力欄を特定するセレクタ */
function focusSelector(el) {
  if (!el || !view.contains(el)) return null;
  const q = (k, v) => `[${k}="${CSS.escape(v)}"]`;
  const d = el.dataset;
  if (d.f && d.id) return q("data-f", d.f) + q("data-id", d.id);
  if (d.pf && d.pid) return q("data-pf", d.pf) + q("data-pid", d.pid);
  if (d.mf && d.pid) return q("data-mf", d.mf) + q("data-pid", d.pid) + q("data-i", d.i);
  if (d.foldall !== undefined) return q("data-foldall", d.foldall); // 「すべて畳む／開く」（押しても、キーボードのフォーカスを残す）
  if (d.secfold !== undefined) return q("data-secfold", d.secfold) + q("data-ag", d.ag ?? "") + q("data-asg", d.asg ?? ""); // 見出しの開閉ボタン（押しても、キーボードのフォーカスを残す）
  if (d.memoopen) return q("data-memoopen", d.memoopen);
  if (d.gadd) return q("data-gadd", d.gadd);
  if (d.msaddName) return q("data-msadd-name", d.msaddName);
  if (d.msaddDate) return q("data-msadd-date", d.msaddDate);
  if (d.cktext) return q("data-cktext", d.cktext);
  if (d.ckadd) return q("data-ckadd", d.ckadd);
  if (d.ckdone) return q("data-ckdone", d.ckdone);
  if (d.ckdel) return q("data-ckdel", d.ckdel);
  if (d.cktoggle) return q("data-cktoggle", d.cktoggle);
  if (d.sdue !== undefined) return "[data-sdue]"; // 週表示の期限の行の開閉
  if (d.set) return q("data-set", d.set);
  // 規則の欄は、書き換えるとキーワードが変わるので、行の位置（data-ri。書き換えても並びは変わらない）で探す
  if (d.rkw !== undefined) return `[data-rkw][data-ri="${CSS.escape(d.ri)}"]`;
  if (d.rpj !== undefined) return `[data-rpj][data-ri="${CSS.escape(d.ri)}"]`;
  if (d.rnew !== undefined) return "[data-rnew]";
  for (const k of ["hnew", "hto", "hnote", "wnew", "wnote"]) if (d[k] !== undefined) return `[data-${k}]`;
  if (d.rt) return q("data-rt", d.rt); // 枠の時刻を直す欄
  if (d.af) return q("data-af", d.af); // 実績修正の欄
  if (d.bkv) return q("data-bkv", d.bkv); // 一括操作の日数・日付・移し先の欄
  if (d.rnewpj !== undefined) return "[data-rnewpj]";
  if (d.waitparty) return q("data-waitparty", d.waitparty);
  if (d.waitexp) return q("data-waitexp", d.waitexp);
  if (d.tq !== undefined) return "[data-tq]"; // 検索欄・状態の絞り込み（上の帯）
  if (d.tstatus !== undefined) return "[data-tstatus]";
  if (d.day) return q("data-day", d.day); // 週表示の日付の見出し（押す・Enter・Space で選んだ日を変えても、フォーカスを残す）
  if (d.nav) return q("data-nav", d.nav); // 日表示の ← →（日付を動かしても、フォーカスを残す）
  for (const k of ["tp", "ch"]) if (d[k] !== undefined) return q(`data-${k}`, d[k]); // 右の列の欄（今日へ・催促）
  return null;
}

/** ガントを開いたとき、今日が左から約 120px の位置になるようスクロールする(レイアウト確定後 = rAF 2 回待ち) */
function scrollToday(smooth) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    // なめらかに動かすのは先頭の枠だけにする(全部に出すと、そろえる処理と互いに止め合って動かない)。ほかの枠は alignGScrolls が追う
    const all = [...view.querySelectorAll(".gscroll")];
    for (const c of smooth ? all.slice(0, 1) : all) {
      const lane = c.querySelector(".g-lane");
      c.scrollTo({ left: Math.max(0, Math.round(lane.offsetWidth * +c.dataset.todayfrac - 120)), behavior: smooth ? "smooth" : "auto" });
    }
  }));
}

/** syncSticky が測った高さ（CSS の変数。px） */
const cssPx = (k) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(k)) || 0;
/** スケジュールのページの固定の段（ヘッダー・操作の行・入力欄・日表示の作業中の帯）の下端（画面の y）。週表示の日付の見出し・期限の行は、カレンダーの枠（.cal.wk）の中に固定するので、足さない */
function stackBottom() {
  return cssPx("--hh") + cssPx("--stop-h") + cssPx("--slot-h") + cssPx("--band-h");
}

/** スケジュールを開いたとき（画面の切り替え・ファイルを開いたとき・「＋ 追加」のタスク追加）と、日表示・週表示を切り替えたときに、時間の軸の先頭に見せる時刻（分） */
const MORNING = 8 * 60;
/**
 * 今の時刻によらず、08:00 を見せる（時間の軸は 00:00〜24:00 で、先頭は夜中のため）。10px 下げて、08:00 の目盛りの文字が段に隠れないようにする。
 * 日表示: 08:00 がページの固定の段（stackBottom）のすぐ下に来るまで、ページを縦にスクロールする。
 * 週表示: カレンダーの枠（.cal.wk）の中を、08:00 が日付の見出し・期限の行（--dh-h・--due-h）のすぐ下に来るまで動かし、ページは先頭へ戻す（枠が画面に入る）
 */
function scrollToMorning() {
  const grid = view.querySelector(".tl-rail, .week .hrs"); // 日表示は時刻のレール（時間軸の .tl-scroll は、横のスクロールバーの分だけ高い）
  if (!grid) return;
  const r = grid.getBoundingClientRect(), y = r.top + r.height * calendarGeometry().pc(MORNING) / 100 - 10;
  const wk = view.querySelector(".cal.wk");
  if (wk) { wk.scrollTop = Math.max(0, wk.scrollTop + y - wk.getBoundingClientRect().top - cssPx("--dh-h") - cssPx("--due-h")); window.scrollTo(0, 0); return; }
  window.scrollTo(0, Math.max(0, window.scrollY + y - stackBottom()));
}

/* ---------- 保存 ---------- */
function banner(msg, actions = {}) {
  if (!msg && !actions.validated && S.data) { refreshBanner(); return; } // 空の文＝失敗の案内を下ろす。検証の結果を出し直す
  S.banner = { msg, actions };
  // 共有に無い枠の削除は、検証の注意に添える（失敗の案内には付けない）
  const orphans = actions.validated ? (S.data?.orphanSessions?.length ?? 0) : 0;
  if (!orphans) S.pendingOrphan = false;
  $("banner").innerHTML = bannerHtml(msg, actions, orphans, S.pendingOrphan);
}
/** データの検証結果（問題・注意）をバナーに出し直す。ファイルを読み直したあと・他の更新を取り込んだあとも、これで出す */
function refreshBanner() {
  const { errors, warnings } = validate(S.data, clock());
  banner(errors.length ? `データに問題があります: ${errors.slice(0, 3).join(" / ")}` : warnings.length ? `注意: ${warnings.slice(0, 2).join(" / ")}` : "", { validated: true });
}

/** 共有・個人の 2 つのファイルを、続けてダウンロードする（ブラウザが連続のダウンロードを確認することがある） */
function downloadJson() {
  exportFiles(S.data).forEach(({ name, text }, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, i * 300));
}

/** ヘッダーの札に出すファイルの情報。書き込めるのは、直接保存できるブラウザで、ファイルを開いているとき。
 *  <input type=file> で選んだファイル（直接保存できないブラウザ）は、選んだときに控えた名前と更新日時を使う */
function fileInfo() {
  const i = store.info(), picker = typeof window.showOpenFilePicker === "function";
  return Object.fromEntries(["shared", "personal"].map((w) => [w, { ...(i[w].name != null ? i[w] : S.chosenFiles?.[w] ?? i[w]), writable: picker && i[w].name != null }]));
}
/** 開いている札の詳細を、押した札の真下に置く（左端をそろえる）。画面の左右 16px の余白からはみ出すときは内側へ寄せ、幅の狭い画面では幅も縮める */
function placeFileInfo() {
  const bar = $("filebar"), pop = bar.querySelector(".fileinfo"), chip = pop?.parentElement.querySelector("[data-fileinfo]");
  if (!pop || !chip) return;
  const vw = document.documentElement.clientWidth, w = Math.min(360, vw - 32);
  pop.style.width = w + "px";
  const b = bar.getBoundingClientRect(), c = chip.getBoundingClientRect();
  pop.style.left = Math.max(16, Math.min(c.left, vw - 16 - w)) - b.left + "px";
  pop.style.top = c.bottom - b.top + 6 + "px";
}

/** 札の詳細を隠す。描き直さない（打ちかけの入力を消さないため。外を押した直後の描き直しは、押したものの処理に任せる） */
function closeFileInfo() {
  if (!S.fileInfo) return;
  S.fileInfo = null;
  const bar = $("filebar");
  bar.querySelector(".fileinfo")?.remove();
  bar.querySelectorAll("[data-fileinfo]").forEach((b) => b.setAttribute("aria-expanded", "false"));
}

/** 画面の入力欄で打ちかけ（打った文字が、まだ change で確定していない）か。描き直すと消えるので、読み直しの描き直しを待たせる */
function isEditing() {
  const el = document.activeElement;
  if (!el || !view.contains(el)) return false;
  const typing = el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "file", "button", "submit", "range", "color"].includes(el.type));
  return typing && el.value !== el.defaultValue;
}
/** 帯のチェックリストの追加欄に、打ったまま送っていない項目があるか（フォーカスが外れていても、描き直すと消える） */
const hasDraftCheck = () => [...view.querySelectorAll(".rb [data-ckadd]")].some((el) => el.value.trim() !== "");

/** 保存と読み直し（競合の当て直しを含む）。中身は ui/sync.js */
const sync = createSync({
  store, getData: () => S.data, setData: (d) => { S.data = d; if (!sync.failed) refreshBanner(); }, render, renderBar, banner, toast,
  visible: () => document.visibilityState !== "hidden", wantFast: () => S.ib.open, isEditing,
});

/** 編集を適用して描画・保存する。edit は、いまのデータへの差分（data → data）で、例外を投げたら理由を表示して、データは変えない。
 *  決まった結果を返す編集（() => data）は、競合のとき、最新のファイルに当て直すと、他の更新を消すので、書かない */
function apply(edit, msg, { quiet = false, ms, rows = false } = {}) {
  let next;
  try { next = edit(S.data); } catch (e) { toast(e.message); render(); return false; }
  const before = S.data;
  S.data = next;
  if (next.tasks.length > before.tasks.length) for (const k of addedFoldKeys(before.tasks, next.tasks)) S.folded.delete(k); // 足したタスクの見出しが畳まれていれば開く（足した行が隠れないため）
  if (!quiet) { patchRowsOnce = rows; render(); }
  if (msg) toast(msg, ms);
  sync.persist(edit);
  return true;
}

/* ---------- ファイルを開く ---------- */
function loaded(data) {
  checkShape(data); // ファイルの読み込みは store が検査済み。ここは、ドロップしたファイルの経路のため
  S.data = data;
  S.folded = initialFolded(data.tasks);
  S.tpop = null;
  S.checkOpen = new Set();
  S.pendingClose = []; S.closeNew = false;
  S.ckKept = new Set(); // 最後のチェックの確認で「続ける」を選んだタスク（画面の中だけ。保存しない）
  S.pendingDone = S.pendingWait = null; // 前のファイルの、Done の確認・待ち先の入力。新しいファイルの同じ ID のタスクへ、持ち越して適用しない
  S.tdPlan = S.tdChase = S.rtOpen = S.actFix = S.mtgSet = S.askSwitch = null; // 今日のタスクの欄・確認も同じ
  sync.reset();
  S.ruleError = "";
  S.openError = "";
  S.pendingOrphan = false;
  refreshBanner();
}

/** mode: "choose"＝which（"shared" | "personal"）のファイル選択を出す / "reopen"＝前回のファイルを、権限の確認だけで開く。
 *  2 つとも開いたときだけデータが返り、画面を開く。片方だけなら、開始画面のまま、足りない方の案内を出す */
async function openFile(mode, which) {
  try {
    const data = await (mode === "reopen" ? store.reopen() : store.choose(which));
    if (data) { loaded(data); S.resetScroll = true; } else S.openError = "";
    if (store.rememberFailed) toast("このブラウザでは、選んだファイルを記憶できません。次回もファイルを選ぶ必要があります");
  } catch (e) {
    if (e?.name === "AbortError") return;
    S.openError = `開けません: ${e.message}`;
    if (S.data) toast(S.openError); // 開始画面は無いので、画面上部の案内ではなく、通知で知らせる
  }
  render();
}

/** 起動時: 権限が許可済みなら、前回のファイルを自動で開く。使えなければ、開始画面に前回のファイルを出す */
async function startup() {
  try {
    const data = await store.restore();
    if (data) { loaded(data); S.resetScroll = true; }
  } catch (e) { S.openError = `前回のファイルを開けません: ${e.message}`; }
  if (!S.data) S.last = await store.lastFile();
  render();
}

/** 設定タブのキーワード規則の編集。エラーは、規則の表の上に出す（描き直しで入力欄が元の値に戻る） */
function ruleApply(edit, msg, { inPlace = false } = {}) {
  try { edit(S.data); } catch (e) { S.ruleError = e.message; render(); return false; }
  S.ruleError = "";
  if (!inPlace) return apply(edit, msg);
  if (!apply(edit, msg, { quiet: true })) return false;
  view.querySelector(".note.err[role=alert]")?.remove();
  patchRuleRows();
  return true;
}

/** 規則の書き換え・プロジェクトの変更が成功したあとは、画面を描き直さず、行の値・属性・件数だけを直す
 *  （描き直すと、押そうとしていた「削除」などが作り直されて、そのクリックが無視される） */
function patchRuleRows() {
  const rules = S.data.settings.projectRules;
  const counts = ruleMeetingCounts(S.data);
  view.querySelectorAll("[data-rkw]").forEach((input) => {
    const i = Number(input.dataset.ri), r = rules[i];
    if (!r) return;
    const tr = input.closest("tr");
    input.dataset.rkw = r.keyword;
    input.value = r.keyword;
    input.setAttribute("aria-label", `キーワード ${r.keyword}`);
    const sel = tr.querySelector("[data-rpj]");
    sel.dataset.rpj = r.keyword;
    sel.value = r.projectId;
    sel.setAttribute("aria-label", `${r.keyword} のプロジェクト`);
    const del = tr.querySelector("[data-rdel]");
    del.dataset.rdel = r.keyword;
    del.setAttribute("aria-label", `${r.keyword} の規則を削除`);
    tr.querySelectorAll("[data-rmove]").forEach((b) => {
      const delta = b.dataset.rmove.slice(b.dataset.rmove.lastIndexOf("|") + 1);
      b.dataset.rmove = `${r.keyword}|${delta}`;
      b.setAttribute("aria-label", `${r.keyword} を${delta === "-1" ? "上" : "下"}へ`);
    });
    tr.querySelector("[data-rcount]").textContent = `${counts[i]} 件`;
  });
}

/** 規則の追加。エラーは通知だけにして、入力欄は描き直さない（打った文字を残す） */
function addRule() {
  S.ruleError = "";
  view.querySelector(".note.err[role=alert]")?.remove();
  const kw = view.querySelector("[data-rnew]")?.value ?? "", pid = view.querySelector("[data-rnewpj]")?.value;
  if (!pid) { toast("先にプロジェクトを追加してください"); return; }
  if (firstBad(view, [["[data-rnew]", "キーワード", !!kw.trim(), kw]])) return;
  const edit = (d) => setProjectRule(d, kw, pid);
  try { edit(S.data); } catch (e) { toast(e.message); return; }
  apply(edit, "規則を保存しました（同じキーワードは置き換えます）");
}

/** 設定タブの休みの追加（終了日があれば期間）。エラーは通知だけにして、入力欄は描き直さない（打った内容を残す） */
function addHolidayFromInput() {
  const val = (k) => view.querySelector(`[data-${k}]`)?.value ?? "";
  const from = val("hnew"), to = val("hto"), kind = val("hkind"), note = val("hnote");
  const range = to !== "";
  if (firstBad(view, [["[data-hnew]", "休みの開始日", !!from.trim(), from]])) return;
  let msg = "休みを追加しました";
  const edit = (d) => (range ? addHolidayRange(d, { from, to, kind, note }) : addHoliday(d, { date: from, kind, note }));
  try {
    edit(S.data);
    if (range) {
      const { days, skipped } = holidayRangeDays(S.data, from, to);
      const fetched = Array.isArray(S.data.settings?.nationalHolidays?.dates) || S.data.settings?.countWeekendsAndHolidays === true; // 土日祝を営業日に数える設定のときは何も除かないので、未取得の注意を付けない
      msg = `${days.length} 日を${kind}として登録しました${skipped ? `（${fetched ? "土日・祝日" : "土日"} ${skipped} 日は除外）` : ""}${fetched ? "" : "。日本の祝日は未取得のため、土日だけを除きました"}`;
    }
  } catch (e) { toast(e.message); return; }
  apply(edit, msg);
}

/** 設定タブの営業日の指定の追加 */
function addWorkdayFromInput() {
  const date = view.querySelector("[data-wnew]")?.value ?? "", note = view.querySelector("[data-wnote]")?.value ?? "";
  if (firstBad(view, [["[data-wnew]", "営業日", !!date.trim(), date]])) return;
  const edit = (d) => addWorkday(d, { date, note });
  try { edit(S.data); } catch (e) { toast(e.message); return; }
  apply(edit, "営業日の指定を追加しました");
}

/** 見出し行の「＋」の大項目・中項目（data-ag / data-asg）を、追加するタスクの置き場にする */
const placeOf = (el) => ({ group: el.dataset.ag ?? "", subgroup: el.dataset.asg ?? "" });

/** ガントの名前入力から追加する。空の名前は何もしない。追加できたら入力を閉じる */
function submitGAdd(input) {
  const name = input.value.trim(), pid = input.dataset.gadd, place = placeOf(input);
  if (!name) { badField(input, "タスク名が空です"); return; }
  const before = S.data.tasks.map((t) => t.id);
  if (apply((d) => addTaskQuick(d, pid, name, clock().date, place))) {
    S.addAt = null; render();
    toast(`${S.data.tasks.map((t) => t.id).find((x) => !before.includes(x))} を追加しました。バーをドラッグして日程を決めます`);
  }
}

/** ガントのマイルストーン追加欄の確定。名前が空・日付が読めないときは、欄を赤くして追加しない。追加できたら欄を閉じる */
function submitMsAdd(el) {
  const pid = el.dataset.msaddName ?? el.dataset.msaddDate;
  const nameEl = view.querySelector(`[data-msadd-name="${CSS.escape(pid)}"]`), dateEl = view.querySelector(`[data-msadd-date="${CSS.escape(pid)}"]`);
  const name = nameEl.value.trim(), date = dateEl.value.trim();
  if (firstBad(view, [[`[data-msadd-name="${CSS.escape(pid)}"]`, "名前", !!name, name], [`[data-msadd-date="${CSS.escape(pid)}"]`, "日付", isDate(date) && !dateEl.classList.contains("bad"), date]])) return; // 読めない日付は、欄を離れた時点（change）で元の値へ戻され、赤（bad）が付く。そのまま追加すると、戻った日付で追加してしまうので、赤のあいだは追加しない
  if (apply((d) => addMilestone(d, pid, { name, date }), "マイルストーンを追加しました")) { S.msAdd = null; render(); }
}

/* ---------- 選択と削除 ---------- */
/** 右の列の欄（予定変更・実績修正・今日へ・催促・会議の設定）と切り替えの確認を、すべて閉じる。作業中の欄（.runpane）は、画面の状態を持たないので、ここに入らない */
const closePanes = () => { closeCard(); S.tdPlan = null; S.tdChase = null; S.askSwitch = null; };
/** 日表示の作業中の帯の浮かぶカード（待ち先の入力・Done の確認）を閉じ、入力途中の値を捨てて、帯の状態の選択へフォーカスを戻す */
const closeRbCard = () => { S.pendingWait = S.pendingDone = null; S.focusSel = '.rb [data-f="status"]'; };
/** 開いている予定変更・実績修正・会議の設定（日表示の浮かぶカード。週表示は行の中の欄）の持ち主の枠の data-blk の値。無ければ null */
const cardKey = () => S.rtOpen ?? S.actFix ?? (S.mtgSet ? `m:${S.mtgSet}` : null);
/** 予定変更・実績修正・会議の設定を閉じ、下書きを捨てる。日表示では、開いたボタンへフォーカスを戻す（S.cardFrom） */
function closeCard() {
  S.rtOpen = S.actFix = S.mtgSet = null; S.cardDraft = null;
  if (S.cardFrom) S.focusSel = S.cardFrom;
  S.cardFrom = null;
}
/** 浮かぶカードの欄の値 → S.cardDraft の形（{ key, date, start, len, end }。無い欄は undefined） */
function readCardDraft(card) {
  const attr = card.dataset.card === "rt" ? "rt" : "af", val = (k) => card.querySelector(`[data-${attr}="${k}"]`)?.value;
  return { key: card.dataset.cardfor, date: val("date"), start: val("start"), len: val("len"), end: val("end") };
}
/** 浮かぶカードを、持ち主の枠の直下に置く（cardPlace。下端が時間軸の 24:00 の線を超えれば直上、右端が時間軸の右端を超えれば右端にそろえる）。枠が見ている日に無ければ隠す */
function placeTlCard() {
  const card = view.querySelector(".tlcard");
  if (!card) return;
  const blk = view.querySelector(`.blk[data-blk="${CSS.escape(card.dataset.cardfor)}"]`), scroll = view.querySelector(".tl-scroll"), body = view.querySelector(".cal-body");
  card.hidden = !blk;
  if (!blk) return;
  const s = scroll.getBoundingClientRect(), b = body.getBoundingClientRect(), layer = card.parentElement.getBoundingClientRect();
  const p = cardPlace(blk.getBoundingClientRect(), { width: card.offsetWidth, height: card.offsetHeight }, { left: s.left, right: s.right, top: b.top, bottom: b.bottom });
  card.style.left = `${p.left - layer.left}px`;
  card.style.top = `${p.top - layer.top}px`;
}
/** 欄か確認を 1 つだけ開く（S[kind] = value）。ほかの欄・確認は閉じる（SPEC: 同時に 1 つだけ） */
function openOnly(kind, value) {
  closePanes();
  S[kind] = value;
}
/** 欄か確認が開いているか（Esc で閉じる対象） */
const anyPane = () => !!(S.rtOpen || S.actFix || S.tdPlan || S.tdChase || S.mtgSet || S.askSwitch);
const clearSel = () => { closePanes(); S.bulkAct = false; };
function removeSelectedSession(s) {
  apply((d) => removeSession(d, s.id), `${s.title} の${s.kind === "actual" ? "実績の枠" : s.actual ? "枠（実績つき）" : "予定の枠"}を削除しました`);
}

/** 表示の好みを反転して保存する。確認待ち（pendingDone）は、描き直しの前に捨てる */
function togglePref(key) {
  S.pendingDone = null;
  S.prefs = { ...S.prefs, [key]: !S.prefs[key] };
  savePrefs(S.prefs);
  render();
}

/** 「更新」・バナーの再読込。読み直せなくても、保存していない編集を捨てる（sync.reset）。
 *  捨てると伝えた編集を残すと、次の保存で、最新のファイルに当て直されてしまう。失敗したときは、再読込のボタンつきのバナーを出す */
async function reloadFile(okMsg) {
  let err = null;
  // 読み直しに成功したときだけ、見出しの開閉を既定から作り直す
  try { S.data = await store.reload(); S.folded = initialFolded(S.data.tasks); } catch (e) { err = e; }
  sync.reset();
  S.ruleError = "";
  S.mtgSkipped = new Set(); // 「参加しない」を押した直後の行は、読み直すと消える
  if (err) banner(`読み直せません: ${err.message}（画面の内容は、まだファイルと違う可能性があります）`, { reload: true, download: true }); else { S.pendingOrphan = false; refreshBanner(); }
  render();
  toast(err ? err.message : okMsg);
}

/* ---------- クリック ---------- */
document.querySelector("nav").addEventListener("click", (e) => {
  const b = e.target.closest("[role=tab]");
  if (!b) return;
  S.screen = b.id.slice(4);
  closeFileInfo();
  S.tpop = null;
  S.pendingDone = null;
  S.pendingWait = null;
  S.pendingClose = [];
  S.ruleError = "";
  clearSel();
  S.resetScroll = true;
  render();
});
/** 「＋ 追加」の窓（dialog）を開く。タブは移さない。開く前に、右の列の欄などを閉じる */
function openAddPop(kind) {
  clearSel(); S.tpop = null; S.projSort = false; S.pendingDone = null; S.pendingWait = null; S.ruleError = "";
  addpop.dataset.kind = kind;
  const { date: today } = clock();
  addpop.innerHTML = kind === "task" ? taskDialogHtml(S.data, {}, today) : projectDialogHtml({}, today);
  render();
  if (!addpop.open) addpop.showModal();
  addpop.querySelector("input,select,textarea")?.focus();
}
/** 窓を閉じて、「＋ 追加」のボタンへフォーカスを戻す */
function closeAddPop() {
  if (addpop.open) addpop.close();
  $("filebar").querySelector("[data-addmenu]")?.focus();
}
addpop.addEventListener("cancel", (e) => { e.preventDefault(); if (!imeActive(e)) closeAddPop(); }); // Esc。背景を押しても閉じない（click は何もしない）
addpop.addEventListener("click", (e) => {
  if (e.target.closest("[data-ap-cancel]")) { closeAddPop(); return; }
  const sb = e.target.closest("[data-ap-submit]");
  if (sb && addpop.dataset.kind === "task") submitTaskAdd({ keepOpen: sb.dataset.apSubmit === "more" });
  else if (sb && addpop.dataset.kind === "project") submitProjectAdd();
});

/** プロジェクトのメモの窓を開く（完了したプロジェクトでも開ける） */
function openMemoPop(pid) {
  const p = S.data.projects.find((o) => o.id === pid);
  if (!p) return;
  memopop.dataset.pid = pid;
  memopop.innerHTML = memoDialogHtml(p);
  if (!memopop.open) memopop.showModal();
  memopop.querySelector("[data-memotext]")?.focus();
}
/** 窓を閉じて、「メモ」のボタンへフォーカスを戻す */
function closeMemoPop() {
  const pid = memopop.dataset.pid;
  if (memopop.open) memopop.close();
  if (pid) view.querySelector(`[data-memoopen="${CSS.escape(pid)}"]`)?.focus();
}
memopop.addEventListener("cancel", (e) => { e.preventDefault(); if (!imeActive(e)) closeMemoPop(); }); // Esc。背景を押しても閉じない
memopop.addEventListener("click", (e) => {
  if (e.target.closest("[data-memocancel]")) { closeMemoPop(); return; }
  if (!e.target.closest("[data-memosave]")) return;
  const pid = memopop.dataset.pid, ta = memopop.querySelector("[data-memotext]");
  if (apply((d) => updateProject(d, pid, { memo: ta.value }), "メモを保存しました")) closeMemoPop(); // 失敗したときは閉じない（入力を残す）
});

/** クリティカルパスの窓を開く。プロジェクトは、絞り込み中のプロジェクトがあればそれ、なければ先頭（プロジェクトがなければ何もしない） */
function openCritPop() {
  const ps = S.data.projects;
  if (!ps.length) return;
  S.crit = { pid: ps.some((p) => p.id === S.filter) ? S.filter : ps[0].id, hide: false };
  critpop.innerHTML = criticalDialogHtml(S.data, S.crit);
  if (!critpop.open) critpop.showModal();
  critpop.querySelector("[data-critproj]")?.focus();
}
/** 窓を閉じて、「クリティカルパス」のボタンへフォーカスを戻す */
function closeCritPop() {
  if (critpop.open) critpop.close();
  view.querySelector("[data-critopen]")?.focus();
}
critpop.addEventListener("cancel", (e) => { e.preventDefault(); if (!imeActive(e)) closeCritPop(); }); // Esc。背景を押しても閉じない
critpop.addEventListener("click", (e) => { if (e.target.closest("[data-critclose]")) closeCritPop(); });
critpop.addEventListener("change", (e) => {
  const sel = e.target.closest("[data-critproj]"), hd = e.target.closest("[data-crithide]");
  if (!sel && !hd) return;
  S.crit = sel ? { ...S.crit, pid: sel.value } : { ...S.crit, hide: hd.checked };
  critpop.innerHTML = criticalDialogHtml(S.data, S.crit);
  critpop.querySelector(sel ? "[data-critproj]" : "[data-crithide]")?.focus(); // 作り直した欄へフォーカスを戻す
});

/** 「使い方」の窓を開く */
function openHelpPop() {
  helppop.innerHTML = helpDialogHtml();
  if (!helppop.open) helppop.showModal();
  helppop.querySelector("[data-helpclose]")?.focus();
}
/** 窓を閉じて、ヘッダーの「使い方」のボタンへフォーカスを戻す */
function closeHelpPop() {
  if (helppop.open) helppop.close();
  document.querySelector("[data-helpopen]")?.focus();
}
helppop.addEventListener("cancel", (e) => { e.preventDefault(); if (!imeActive(e)) closeHelpPop(); }); // Esc。背景を押しても閉じない
helppop.addEventListener("click", (e) => { if (e.target.closest("[data-helpclose]")) closeHelpPop(); });
document.querySelector("[data-helpopen]").addEventListener("click", openHelpPop);

/** 「＋ 追加」のメニューを閉じる（描き直しで filebar が作り直されたときも閉じた状態に戻る） */
function closeAddMenu() {
  const m = $("addmenu");
  if (!m?.classList.contains("open")) return;
  m.classList.remove("open");
  m.querySelector("[data-addmenu]")?.setAttribute("aria-expanded", "false");
}

/** プロジェクトを 1 件足して、リストでその名前の欄を開く（ガント・リストの「＋ プロジェクトを追加」と、ヘッダーの「＋ 追加」で共通） */
function addProjectNow() {
  const before = S.data.projects.map((p) => p.id);
  if (apply((d) => addProject(d, { name: "新しいプロジェクト" }, clock().date), "プロジェクトを追加しました。名前・期間を入力してください")) {
    const id = S.data.projects.map((p) => p.id).find((x) => !before.includes(x));
    clearSel(); S.tpop = null; S.filter = id; S.screen = "list"; S.resetScroll = true; S.focusSel = `[data-pf="name"][data-pid="${id}"]`; render();
  }
}

/** 保存できていない変更を捨てる操作（「更新」・札からのファイルの選び直し）の前に呼ぶ。保存に失敗しているときは、1 度目は警告だけ出して false（同じ失敗のまま 2 度目で true）。
 *  いったん復旧して、また失敗したときは、警告からやり直す（失敗の回は sync.episode で見分ける） */
async function mayDiscardUnsaved(what) {
  await sync.whenIdle();
  if (!sync.failed) return true;
  if (S.confirmEpisode === sync.episode) { S.confirmEpisode = null; return true; }
  S.confirmEpisode = sync.episode;
  toast(`保存できていない変更があります。${what}`);
  return false;
}

$("filebar").addEventListener("click", async (e) => {
  const fi = e.target.closest("[data-fileinfo]");
  if (fi) { S.fileInfo = S.fileInfo === fi.dataset.fileinfo ? null : fi.dataset.fileinfo; render(); return; }
  if (e.target.closest("[data-addmenu]")) { const m = $("addmenu"), open = !m.classList.contains("open"); m.classList.toggle("open", open); m.querySelector("[data-addmenu]").setAttribute("aria-expanded", String(open)); return; }
  const ap = e.target.closest("[data-addpop]");
  if (ap) { closeAddMenu(); openAddPop(ap.dataset.addpop); return; }
  if (e.target.closest("[data-refresh]")) {
    if (!(await mayDiscardUnsaved("もう一度「更新」を押すと破棄して読み直します"))) return;
    reloadFile("ファイルから読み直しました");
    return;
  }
  const pick = e.target.closest("[data-open]");
  if (pick) {
    if (S.data && !(await mayDiscardUnsaved("もう一度ファイルを選ぶと破棄して選び直します"))) return; // 開始画面（データなし）は、捨てる編集がない
    closeFileInfo(); openFile("choose", pick.dataset.open);
  }
  if (e.target.closest("[data-download]")) downloadJson();
});
$("banner").addEventListener("click", async (e) => {
  if (e.target.closest("[data-download]")) downloadJson();
  if (e.target.closest("[data-reload]")) reloadFile("再読込しました");
  const again = () => banner(S.banner.msg, S.banner.actions); // いま出している案内のまま、確認の状態だけ変えて描く
  if (e.target.closest("[data-orphan-clear]")) { S.pendingOrphan = true; again(); }
  if (e.target.closest("[data-orphan-cancel]")) { S.pendingOrphan = false; again(); }
  if (e.target.closest("[data-orphan-ok]")) {
    S.pendingOrphan = false;
    const n = S.data.orphanSessions?.length ?? 0;
    apply((d) => removeOrphanSessions(d), `共有ファイルに無いタスクの作業枠 ${n} 件を削除しました`);
    if (!sync.failed) refreshBanner(); else again();
  }
});

/** 画面の外(ヘッダー・余白)のクリックでも、メニュー・札・並べ替えの窓などを閉じる。
 *  画面の描き直しで target が DOM から外れる前に判定するため、キャプチャ段階で処理する */
document.addEventListener("click", (e) => {
  if (!e.target.closest("#addmenu")) closeAddMenu(); // メニューの外のクリックで閉じる
  if (S.fileInfo && !e.target.closest(".fileinfo,[data-fileinfo]")) closeFileInfo(); // 札の詳細は、外のクリックで閉じる（以降の処理は、そのまま続ける）
  if (armedDel && !e.target.closest(".del2-armed")) disarmDel(); // 2 度押しは、ほかの場所を押すと元に戻る
  if (S.projSort && !e.target.closest(".psort,[data-projsort]")) { S.projSort = false; render(); return; } // 並べ替えの窓は、窓と「並べ替え」の外のクリックで閉じる（↑↓で描き直しても、キャプチャ段階なので中の判定を誤らない）
  if (S.tpop && !view.contains(e.target)) { closeTaskPop(); render(); return; } // ガントの編集の窓は、画面の外のクリックでも閉じる
}, true);

/* ---------- 削除の 2 度押し ----------
 * 削除のボタン（data-del・data-pdel・data-msdel・data-delsess）は、1 度目で、押した場所のまま「削除する」（赤）に変わり、2 度目で実行する。
 * 画面の並びは動かない（描き直さない）。5 秒・Esc・ほかの場所のクリック・フォーカスが外れる・描き直しで、元に戻る。注記（data-del2note）は、ボタンの下に重ねて出す */
const DEL2_MS = 5000;
let armedDel = null;
function disarmDel() {
  if (!armedDel) return;
  const { btn, html, cls, label, note, timer } = armedDel;
  clearTimeout(timer);
  note?.remove();
  btn.innerHTML = html; btn.className = cls; btn.style.minWidth = ""; if (label == null) btn.removeAttribute("aria-label"); else btn.setAttribute("aria-label", label);
  armedDel = null;
}
function armDel(btn) {
  disarmDel();
  const r = btn.getBoundingClientRect();
  const text = btn.dataset.del2note;
  let note = null;
  if (text) {
    note = document.createElement("span");
    note.className = "del2-note"; note.setAttribute("role", "status"); note.textContent = text;
    note.style.left = `${Math.round(r.left)}px`; note.style.top = `${Math.round(r.bottom + 2)}px`;
    document.body.appendChild(note);
  }
  armedDel = { btn, html: btn.innerHTML, cls: btn.className, label: btn.getAttribute("aria-label"), note, timer: setTimeout(disarmDel, DEL2_MS) };
  btn.style.minWidth = `${Math.ceil(r.width)}px`;
  btn.innerHTML = "削除する"; btn.classList.add("del2-armed"); btn.setAttribute("aria-label", `${btn.getAttribute("aria-label") ?? "削除"}（もう一度押すと削除します）`);
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && armedDel) { disarmDel(); e.stopPropagation(); } }, true);
view.addEventListener("focusout", (e) => { if (armedDel && e.target === armedDel.btn) disarmDel(); });

view.addEventListener("click", (e) => {
  const q = (sel) => e.target.closest(sel);
  const dbtn = q("[data-del],[data-pdel],[data-msdel],[data-delsess]");
  if (dbtn && !dbtn.disabled) { if (!dbtn.classList.contains("del2-armed")) { armDel(dbtn); return; } disarmDel(); }
  if (q("[data-tpopclose]")) { closeTaskPop(); render(); return; }
  if (q("[data-projsort]")) { S.projSort = !S.projSort; render(); return; } // プロジェクトの並べ替えの窓を開閉する
  const pm = q("[data-projmv]");
  if (pm) { const [pid, dl] = pm.dataset.projmv.split(":"); apply((d) => moveProjectOrder(d, pid, Number(dl))); return; } // 1 回押すごとに保存する。窓は開いたまま
  const ckt = q("[data-cktoggle]");
  if (ckt) { const id = ckt.dataset.cktoggle; if (S.checkOpen.has(id)) S.checkOpen.delete(id); else S.checkOpen.add(id); render(); return; }
  const ckd = q("[data-ckdel]");
  if (ckd) { const [tid, iid] = ckd.dataset.ckdel.split("|"); apply((d) => removeChecklistItem(d, tid, iid)); return; }
  if (S.screen === "schedule" && S.sview === "day" && cardKey() && !q(".tlcard") && !q(`.blk[data-blk="${CSS.escape(cardKey())}"]`)) { S.cardFrom = null; closeCard(); render(); } // 浮かぶカードは、カードと持ち主の枠の外のクリックで閉じる（閉じたあと、押したものの操作もそのまま行う）
  if (S.screen === "schedule" && S.sview === "day" && (S.pendingWait || S.pendingDone) && view.querySelector(".rb-card") && !q(".rb-card,.rb")) { closeRbCard(); if (q("input,select,textarea,button,a[href],[tabindex]")) S.focusSel = null; render(); } // 作業中の帯のカードは、カードと帯の外のクリックで閉じる（同上）。押した先が入力欄・ボタンなどなら、フォーカスはそこに残す（状態の選択へ戻さない）
  const pk = blockPressKind(q);
  const press = S.screen === "schedule" && Date.now() >= noBlockClickUntil && (pk === null || pk === "drag"); // カレンダーの押下（ボタン・つまみ・ドラッグとつまみの操作の直後を除く）
  const wcol = press && S.sview === "week" ? q(".cal.wk .col[data-date]") : null;
  const daySel = !!wcol && pickWkDay(wcol.dataset.date); // 週表示: 押した列（ブロック・列の空いた所）の日を選ぶ。タスクの枠は、続けて編集の窓も開く
  const ge = q("[data-gedit]") ?? (press ? q(".blk")?.querySelector("[data-gedit]") : null); // タスクの枠は、件名を押したときと同じ（編集の窓。週表示・日表示）
  if (ge) { const r = ge.getBoundingClientRect(); openTaskPop(ge.dataset.gedit, e.detail ? e.clientX : r.left, e.detail ? e.clientY : r.bottom); return; } // キーボード(detail 0)は、ボタンの位置に出す
  // 編集の窓の外(バー・タスク名以外)のクリックで閉じる
  if (S.tpop && !q(".tpop,[data-gt],[data-gh]")) { closeTaskPop(); render(); } // 閉じたあと、押したものの操作もそのまま行う
  let cleared = daySel;
  const { date: today, time } = clock();
  const now = clock();

  if (q("[data-radd]")) { addRule(); return; }
  if (q("[data-hadd]")) { addHolidayFromInput(); return; }
  if (q("[data-wadd]")) { addWorkdayFromInput(); return; }
  const hdel = q("[data-hdel]");
  if (hdel) { apply((d) => removeHoliday(d, hdel.dataset.hdel), "休みを外しました"); return; }
  const wdel = q("[data-wdel]");
  if (wdel) { apply((d) => removeWorkday(d, wdel.dataset.wdel), "営業日の指定を外しました"); return; }
  const rmove = q("[data-rmove]");
  if (rmove) {
    const [kw, delta] = [rmove.dataset.rmove.slice(0, rmove.dataset.rmove.lastIndexOf("|")), Number(rmove.dataset.rmove.slice(rmove.dataset.rmove.lastIndexOf("|") + 1))];
    ruleApply((d) => moveProjectRule(d, kw, delta), "規則の順序を変えました");
    return;
  }
  const rdel = q("[data-rdel]");
  if (rdel) { ruleApply((d) => removeProjectRule(d, rdel.dataset.rdel), "規則を削除しました"); return; }
  if (q("[data-reopen]")) { openFile("reopen"); return; }
  const pick = !S.data && q("[data-open]"); // 開始画面の「共有／個人ファイルを選ぶ」。データがあるときの data-open は、プロジェクトの絞り込み（下）
  if (pick) { openFile("choose", pick.dataset.open); return; }
  /* プロジェクト画面 */
  const gw = q("[data-gwin]"); if (gw) { S.gwin = gw.dataset.gwin; S.resetScroll = true; render(); return; }
  if (q("[data-tclear]")) { S.tq = ""; S.tstatus = ""; render(); return; }
  const bkb = q("[data-bk]"); if (bkb) { bulkRun(bkb.dataset.bk); return; }
  if (q("[data-hidedone]")) { S.prefs = { ...S.prefs, hideDone: !S.prefs.hideDone }; savePrefs(S.prefs); render(); return; }
  if (q("[data-showclosed]")) { S.prefs = { ...S.prefs, showClosed: !S.prefs.showClosed }; savePrefs(S.prefs); render(); return; }
  if (q("[data-gotoday]")) { scrollToday(true); return; }
  if (q("[data-critopen]")) { openCritPop(); return; }
  const f = q("[data-filter]"); if (f) { S.filter = f.dataset.filter; S.resetScroll = true; render(); return; }
  if (q("[data-addproject]")) { addProjectNow(); return; }
  const rp = q("[data-rmpre]");
  if (rp) { const [id, pre] = rp.dataset.rmpre.split("|"); apply((d) => updateTask(d, id, { predecessors: d.tasks.find((t) => t.id === id).predecessors.filter((x) => x !== pre) }, today), "前のタスクを外しました"); return; }
  const at = q("[data-addat]");
  if (at) {
    const pid = at.dataset.addat, place = placeOf(at), before = S.data.tasks.map((t) => t.id);
    if (apply((d) => addTaskQuick(d, pid, "新しいタスク", today, place))) {
      const id = S.data.tasks.map((t) => t.id).find((x) => !before.includes(x));
      S.focusSel = `#f-${id}-t`; render(); toast(`${id} を追加しました`);
    }
    return;
  }
  const mpo = q("[data-memoopen]");
  if (mpo) { openMemoPop(mpo.dataset.memoopen); return; }
  const fa = q("[data-foldall]");
  if (fa) { S.folded = toggleFolds(S.folded, projectFoldKeys(S.data.tasks, fa.dataset.foldall)); render(); return; }
  const sf = q("[data-secfold]");
  if (sf) { const k = foldKey(sf.dataset.secfold, sf.dataset.ag, sf.dataset.asg); if (!S.folded.delete(k)) S.folded.add(k); render(); return; }
  const go = q("[data-gopen]");
  if (go) { S.msAdd = null; S.folded.delete(foldKey(go.dataset.gopen, go.dataset.ag ?? "", go.dataset.asg ?? "")); S.addAt = { pid: go.dataset.gopen, ...placeOf(go) }; S.focusSel = `[data-gadd="${go.dataset.gopen}"]`; render(); return; }
  const gok = q("[data-gaddok]");
  if (gok) { submitGAdd(view.querySelector(`[data-gadd="${CSS.escape(gok.dataset.gaddok)}"]`)); return; }
  if (q("[data-gaddno]")) { S.addAt = null; render(); return; }
  const mo = q("[data-msgopen]");
  if (mo) { S.addAt = null; S.msAdd = { pid: mo.dataset.msgopen }; S.focusSel = `[data-msadd-name="${CSS.escape(mo.dataset.msgopen)}"]`; render(); return; }
  const mok = q("[data-msgok]");
  if (mok) { submitMsAdd(view.querySelector(`[data-msadd-name="${CSS.escape(mok.dataset.msgok)}"]`)); return; }
  if (q("[data-msgno]")) { S.msAdd = null; render(); return; }
  const gn = q("[data-goto]");
  if (gn) { closeTaskPop(); const t = S.data.tasks.find((x) => x.id === gn.dataset.goto); S.filter = t.projectId ?? "none"; S.screen = "list"; S.hlId = t.id; S.focusSel = `#f-${t.id}-t`; S.resetScroll = true; render(); return; }
  const ma = q("[data-msadd]");
  if (ma) { const p = S.data.projects.find((x) => x.id === ma.dataset.msadd); apply((d) => addMilestone(d, p.id, { name: "新しいマイルストーン", date: p.due }), "マイルストーンを追加しました"); return; }
  const md = q("[data-msdel]");
  if (md) { const [pid, i] = md.dataset.msdel.split("|"); const ms = msKey(pid, +i); apply((d) => deleteMilestone(d, pid, +i, ms), "マイルストーンを削除しました"); return; }
  const dl = q("[data-del]"); // 削除（2 度目の押下。1 度目は上の armDel）
  if (dl) { const id = dl.dataset.del, name = taskTitle(id); closeTaskPop(); apply((d) => deleteTask(d, id), `${name} を削除しました`); return; }
  const pd = q("[data-pdel]");
  if (pd) { const id = pd.dataset.pdel; if (S.filter === id) S.filter = "all"; apply((d) => deleteProject(d, id), "プロジェクトを削除しました"); return; }

  const wk = q("[data-waitok]");
  if (wk) { submitWait(wk.dataset.waitok); return; }
  if (q("[data-waitno]")) { S.pendingWait = null; render(); return; }
  if (q("[data-doneno]")) { S.pendingDone = null; render(); return; }
  const lk = q("[data-lastok]"); // 最後のチェックのあとの「Done にする」。未来の予定の枠があれば、続けて解除の確認
  if (lk && S.pendingDone) { const pd = S.pendingDone; if (pd.future.length) { S.pendingDone = { ...pd, stage: "future" }; render(); return; } S.pendingDone = null; setStatus(pd.id, "Done", []); return; }
  const lkp = q("[data-lastkeep]"); if (lkp) { S.ckKept.add(lkp.dataset.lastkeep); S.pendingDone = null; render(); return; } // 「続ける」: そのタスクのチェックを 1 つ外すまで、出し直さない
  const pco = q("[data-pcok]"); // プロジェクトの完了の確認の「完了にする」。行き先は、押した時点のデータで決め直す（対象でなくなっていれば、閉じるだけ）
  if (pco) { const pid = pco.dataset.pcok, to = projectCloseTo(S.data, pid), name = S.data.projects.find((p) => p.id === pid)?.name; if (to && S.pendingClose[0]?.to !== to) { render(); return; } S.pendingClose.shift(); if (to) apply((d) => updateProject(d, pid, { status: to }), closedMsg(name, to), { ms: CLOSED_MS }); else render(); return; } // 描いたあとにデータが変わり（読み直し）、行き先が出した文言と違えば、当てずに描き直す
  if (q("[data-pcno]")) { S.pendingClose.shift(); render(); return; } // 「続ける」: そのプロジェクトのタスクの状態が変わって、また未完了が 0 件になるまで出ない
  const ck = q("[data-ckall]"); // チェックの警告の「残りをチェックして Done」（「未完了のまま」は無い）
  if (ck && S.pendingDone) {
    const pd = S.pendingDone;
    if (pd.future.length) { S.pendingDone = { ...pd, stage: "future", checkAll: true }; render(); return; } // 続けて予定枠の確認
    S.pendingDone = null;
    setStatus(pd.id, pd.status, [], true);
    return;
  }
  const dk = q("[data-doneok]");
  if (dk) {
    const pd = S.pendingDone; S.pendingDone = null;
    setStatus(pd.id, pd.status, pd.future.filter((sid) => futurePlanned(S.data, pd.id, clock()).includes(sid)), !!pd.checkAll); // 確認を出してから始まった枠は消さない
    return;
  }

  /* 作業中（右の列の行・カレンダーのブロックのボタン・上の固定の段の切り替えの確認） */
  if (q("[data-belowmore]")) { view.querySelector(".tl-more")._first?.scrollIntoView({ block: "nearest" }); return; } // 数えた枠のうち、いちばん上の枠を見える所へ（固定の段と帯に隠れないのは、枠の scroll-margin）
  const rs = q("[data-runstart]"); if (rs) { const v = rs.dataset.runstart, k = v.indexOf(":"), kind = v.slice(0, k), id = v.slice(k + 1); startRun(kind === "meeting" ? { kind, eventId: id } : { kind: "task", taskId: id }); return; }
  if (q("[data-runfinish]")) { finishRun(); return; }
  if (q("[data-runcancel]")) { cancelRun(); return; }
  if (q("[data-runswitchok]")) { switchRun(); return; }
  if (q("[data-runswitchno]")) { S.askSwitch = null; render(); return; }
  const rsb = q("[data-runstart-block]"); if (rsb) { const v = rsb.dataset.runstartBlock, k = v.indexOf(":"), kind = v.slice(0, k), id = v.slice(k + 1); startRun(kind === "meeting" ? { kind, eventId: id } : { kind: "task", taskId: id }, rsb.dataset.slot); return; } // 日表示の枠の「開始」。タスクの枠から押したときは、その枠の ID を作業中に残す

  /* スケジュールの枠・選んだ日の予定の行のボタンと、右の列（催促・この週のタスク候補） */
  const rto = q("[data-rtopen]"); // 「予定変更」（日表示は枠の浮かぶカード、週表示は選んだ日の予定の行）。その枠の時刻の行を、日付・開始・終了のその場入力に変える（同じ枠をもう一度押すと閉じる）。ほかの欄・確認は閉じる
  if (rto) { const id = rto.dataset.rtopen; openOnly("rtOpen", S.rtOpen === id ? null : id); S.focusSel = S.rtOpen ? '[data-rt="start"]:not([disabled])' : S.focusSel; if (S.rtOpen && S.sview === "day") S.cardFrom = `[data-rtopen="${CSS.escape(id)}"]`; render(); return; }
  const afo = q("[data-actfix]"), mfo = q("[data-mtgfix]"); // 「実績修正」（タスクの実績のある枠・会議）。同じものをもう一度押すと閉じる
  if (afo || mfo) { const key = afo ? afo.dataset.actfix : `m:${mfo.dataset.mtgfix}`; openOnly("actFix", S.actFix === key ? null : key); S.focusSel = S.actFix ? '[data-af="start"]:not([disabled])' : S.focusSel; if (S.actFix && S.sview === "day") S.cardFrom = afo ? `[data-actfix="${CSS.escape(key)}"]` : `[data-mtgfix="${CSS.escape(mfo.dataset.mtgfix)}"]`; render(); return; }
  const mso = q("[data-mtgset]"); // 「会議の設定」。行の下に、プロジェクトの選択の欄を開く
  if (mso) { const id = mso.dataset.mtgset; openOnly("mtgSet", S.mtgSet === id ? null : id); if (S.mtgSet && S.sview === "day") { S.cardFrom = `[data-mtgset="${CSS.escape(id)}"]`; S.focusSel = '.tlcard [data-mt="projectId"]'; } render(); return; }
  if (q("[data-duemore]")) { S.dueMore = !S.dueMore; render(); return; } // 「開始の時間です」の帯の「ほか N 件」（画面だけで持つ。ファイルには書かない）
  const cgt = q("[data-cgtoggle]"); // 右の列の組・登録済み・完了の開閉（画面だけで持つ。ファイルには書かない）
  if (cgt) { S.cgOpen.set(cgt.dataset.cgtoggle, cgt.getAttribute("aria-expanded") !== "true"); render(); return; }
  const tw = q("[data-tdweek]"); if (tw) { moveTodoWeek(addDays(S.todoWeek, 7 * +tw.dataset.tdweek)); return; }
  if (q("[data-tdweek-today]")) { moveTodoWeek(mondayOf(today)); return; }
  const tdp = q("[data-tdplan]"); // 今日へ（右の列の行）。開閉。ほかの欄は閉じる
  if (tdp) { const id = tdp.dataset.tdplan; if (S.tdPlan?.key === id) { S.tdPlan = null; S.focusSel = null; render(); } else openPlan(id); return; }
  const tps = q("[data-tdplansave]"); // 今日に入れる（今日の予定の枠を足す）。欄の値は、押したときに読む。失敗しても打った値が消えないよう、先に S.tdPlan へ写す
  if (tps) {
    const id = tps.dataset.tdplansave, form = tps.closest(".tdplan"), tf = readTimeField(form, "tp");
    S.tdPlan = tdPlanDraft(form, id);
    if (tf.error) { showTfError(form, tf.error); return; }
    const { start, end } = tf, title = taskTitle(id); // 23:59 を超えるときは、時刻の部品が先に断る
    let r;
    if (apply((d) => { r = addSession(d, id, { date: S.sdate, start, end }); if (r.error) throw new Error(r.error); return r.data; }, null, { quiet: true })) {
      S.tdPlan = null; render();
      toast(S.sdate === today ? `「${title}」を今日の ${start}–${end} に入れました${r.warning ? `（${r.warning}）` : ""}` : `「${title}」を ${fmtMD(S.sdate)} の ${start}–${end} に入れました${r.warning ? `（${r.warning}）` : ""}`);
    }
    return;
  }
  if (q("[data-tdplancancel]")) { S.tdPlan = null; render(); return; }
  const chd = q("[data-chasedone]"), che = q("[data-chaseedit]"); // 催促の組の「催促した」「待ち先・予定日を直す」。同じ行の同じ種類をもう一度押すと閉じる。ほかの入力欄は閉じる
  if (chd || che) { const b = chd ?? che, id = b.dataset.chasedone ?? b.dataset.chaseedit, mode = chd ? "done" : "edit"; if (S.tdChase?.key === id && S.tdChase.mode === mode) { S.tdChase = null; S.focusSel = null; render(); } else openChase(id, mode); return; }
  const chc = q("[data-chasecopy]"); // 催促の下書きのコピー（クリップボードへ。失敗しても、文面は画面に出ている）
  if (chc) { const text = chaseDraftOf(S.data, S.data.tasks.find((t) => t.id === chc.dataset.chasecopy) ?? {}); if (text) navigator.clipboard?.writeText(text).then(() => toast("下書きをコピーしました"), () => toast("コピーできませんでした。文面を選んでコピーしてください")); return; }
  const chs = q("[data-chasesave]"); // 記録する・保存。欄の値は、押したときに読む。失敗しても打った値が消えないよう、先に S.tdChase へ写す
  if (chs) {
    const id = chs.dataset.chasesave;
    S.tdChase = tdChaseDraft(chs.closest(".tdchaseform"), id, S.tdChase?.mode);
    const { mode, days, party, expected } = S.tdChase, title = taskTitle(id);
    if (mode === "edit" && firstBad(chs.closest(".tdchaseform"), [['[data-ch="party"]', "待ち先", !!party.trim(), party]])) return;
    const edit = mode === "done"
      ? (d) => markChased(d, id, days, today)
      : (d) => updateTask(d, id, { waitingOn: { party, expected: expected || null } }, today);
    if (apply(edit, null, { quiet: true })) {
      S.tdChase = null; render();
      toast(mode === "done" ? `「${title}」の催促を記録しました（${days} 日後に回答予定）` : `「${title}」の待ち先・予定日を直しました`);
    }
    return;
  }
  if (q("[data-chasecancel]")) { S.tdChase = null; render(); return; }

  /* 稼働画面 */
  const wo = q("[data-wlopen]"); if (wo) { const id = wo.dataset.wlopen; S.wlEdit.open = S.wlEdit.open.includes(id) ? S.wlEdit.open.filter((x) => x !== id) : [...S.wlEdit.open, id]; S.focusSel = `[data-wlopen="${CSS.escape(id)}"]`; render(); return; }
  const wp = q("[data-wperiod]"); if (wp) { S.wperiod = wp.dataset.wperiod; S.wlEdit = wlInit(); render(); return; }
  const wn = q("[data-wnav]"); if (wn) { S.wdate = shiftWorkloadDate(S.wperiod, S.wdate, +wn.dataset.wnav); S.wlEdit = wlInit(); render(); return; }
  if (q("[data-wtoday]")) { S.wdate = today; S.wlEdit = wlInit(); render(); return; }
  const wed = q("[data-wledit]"); // 稼働の「編集」: そのタスクの一覧を開いて編集の状態にする。もう一度押すと編集の状態だけ終える（一覧は残る）。編集の状態は 1 か所だけなので、ほかの入力は捨てる
  if (wed) {
    const id = wed.dataset.wledit, on = S.wlEdit.edit?.kind === "task" && S.wlEdit.edit.taskId === id;
    S.wlEdit = { ...S.wlEdit, open: on || S.wlEdit.open.includes(id) ? S.wlEdit.open : [...S.wlEdit.open, id], edit: on ? null : { kind: "task", taskId: id }, fix: null, add: null, other: null, mtg: null };
    S.focusSel = `[data-wledit="${CSS.escape(id)}"]`; render(); return;
  }
  if (q("[data-wlother]")) { // 稼働の［＋ ほかのタスクの実績を足す］: 表の下の入力欄を開く。編集の状態は 1 か所だけなので、ほかの編集は捨てる
    const o = otherInit(S.data, S.wperiod, periodRange(S.wperiod, S.wdate), today);
    S.wlEdit = { ...S.wlEdit, edit: null, fix: null, add: null, other: o, mtg: null }; S.focusSel = o.date ? '[data-wf="start"]' : '[data-wf="date"]'; render(); return;
  }
  if (q("[data-wlothercancel]")) { S.wlEdit = { ...S.wlEdit, other: null }; S.focusSel = "[data-wlother]"; render(); return; }
  const wos = q("[data-wlothersave]"); // 足す先のタスクは、選択欄から読む。保存したら、そのタスクが期間の表に出るなら一覧を開く
  if (wos) {
    const box = wos.closest(".inl"), id = box.querySelector("[data-wlothertask]").value, slot = readWlSlot(box);
    if (!slot) return;
    let r; try { r = addWlActual(S.data, id, slot, now); } catch (e) { toast(e.message); return; }
    if (!S.wlEdit.open.includes(id)) S.wlEdit = { ...S.wlEdit, open: [...S.wlEdit.open, id] };
    if (apply((d) => addWlActual(d, id, slot, now).data, null, { quiet: true })) wlAfterEdit("[data-wlother]", r.warning);
    return;
  }
  const wmt = q("[data-wlmtg]"); // 稼働の会議の「編集」: その行の下に入力欄を開く。編集の状態は 1 か所だけなので、ほかの編集は捨てる。もう一度押すと閉じる
  if (wmt) { S.wlEdit = openWlMtg(S.wlEdit, wmt.dataset.wlmtg); S.focusSel = S.wlEdit.mtg ? '[data-wf="start"]' : `[data-wlmtg="${CSS.escape(wmt.dataset.wlmtg)}"]`; render(); return; }
  if (q("[data-wlmtgcancel]")) { const id = S.wlEdit.mtg?.id; S.wlEdit = { ...S.wlEdit, mtg: null }; S.focusSel = `[data-wlmtg="${CSS.escape(id ?? "")}"]`; render(); return; }
  const wms = q("[data-wlmtgsave]"); // 稼働の会議の実績の保存（スケジュールの会議の実績修正と同じ setMeetingActual）。失敗しても欄は描き直さない
  if (wms) {
    const box = wms.closest(".inl"), id = wms.dataset.wlmtgsave, tf = readTimeField(box, "wf");
    if (tf.error) { showTfError(box, tf.error); return; }
    const edit = (d) => setMeetingActual(d, id, { start: tf.start, end: tf.end }, now);
    try { edit(S.data); } catch (e) { toast(e.message); return; }
    if (apply(edit, null, { quiet: true })) wlAfterEdit(`[data-wlmtg="${CSS.escape(id)}"]`);
    return;
  }
  const wmc = q("[data-wlmtgclear]"); // 稼働の会議の「実績を消す」（確認なし）: 会議が確認済みでなくなるので表から外れる
  if (wmc) {
    const id = wmc.dataset.wlmtgclear;
    if (apply((d) => clearMeetingActual(d, id), null, { quiet: true })) wlAfterEdit(wlFocusAfter(S.data, periodRange(S.wperiod, S.wdate))); // 会議が表から消える: 残る会議の先頭、無ければ「ほかのタスク」
    return;
  }
  const wfx = q("[data-wlfix]"); // 稼働の［直す］: その行を入力欄にする（直す・足すは同時に開かない）
  if (wfx) { S.wlEdit = { ...S.wlEdit, fix: wfx.dataset.wlfix, add: null }; S.focusSel = '[data-wf="start"]'; render(); return; }
  if (q("[data-wlfixcancel]")) { const sid = S.wlEdit.fix; S.wlEdit = { ...S.wlEdit, fix: null }; S.focusSel = `[data-wlfix="${CSS.escape(sid ?? "")}"]`; render(); return; }
  const wfs = q("[data-wlfixsave]"); // 稼働の実績の保存。Done・完了したプロジェクトのタスクも通す。欄の値は押したときに読み、失敗しても欄は描き直さない（打った値を残す）
  if (wfs) {
    const box = wfs.closest(".inl"), sid = wfs.dataset.wlfixsave, slot = readWlSlot(box);
    if (!slot) return;
    let r; try { r = saveWlActual(S.data, sid, slot, now); } catch (e) { toast(e.message); return; }
    if (apply((d) => saveWlActual(d, sid, slot, now).data, null, { quiet: true })) wlAfterEdit(`[data-wlfix="${CSS.escape(sid)}"]`, r.warning);
    return;
  }
  const wrm = q("[data-wlremove]"); // 稼働の［外す］（確認なし）: 予定の枠の実績は actual だけを外し、実績だけの枠は枠ごと消す。外せないとき（Done のタスクの未来の予定の枠など）は理由を出す
  if (wrm) {
    const sid = wrm.dataset.wlremove, s = allSessions(S.data).find((x) => x.id === sid);
    if (!s) { render(); return; }
    if (apply((d) => removeWlActual(d, sid, now), null, { quiet: true })) wlAfterEdit(wlFocusAfter(S.data, periodRange(S.wperiod, S.wdate), { taskId: s.taskId, today: clock().date }));
    return;
  }
  const wad = q("[data-wladd]"); // 稼働の［＋実績を足す］: 日付だけを入れた入力欄を開く
  if (wad) {
    const date = addDefaultDate(S.wperiod, periodRange(S.wperiod, S.wdate), today);
    S.wlEdit = { ...S.wlEdit, fix: null, add: { taskId: wad.dataset.wladd, date } }; S.focusSel = date ? '[data-wf="start"]' : '[data-wf="date"]'; render(); return;
  }
  if (q("[data-wladdcancel]")) { const id = S.wlEdit.add?.taskId; S.wlEdit = { ...S.wlEdit, add: null }; S.focusSel = `[data-wladd="${CSS.escape(id ?? "")}"]`; render(); return; }
  const was = q("[data-wladdsave]");
  if (was) {
    const box = was.closest(".inl"), id = was.dataset.wladdsave, slot = readWlSlot(box);
    if (!slot) return;
    let r; try { r = addWlActual(S.data, id, slot, now); } catch (e) { toast(e.message); return; }
    if (apply((d) => addWlActual(d, id, slot, now).data, null, { quiet: true })) wlAfterEdit(`[data-wladd="${CSS.escape(id)}"]`, r.warning);
    return;
  }

  /* スケジュール画面 */
  const sv = q("[data-sview]"); if (sv) { S.sview = sv.dataset.sview; closePanes(); render(); return; }
  const nv = q("[data-nav]"); if (nv) { moveSdate(addDays(S.sdate, +nv.dataset.nav)); return; }
  if (q("[data-sgoto]")) { moveSdate(today); return; }
  if (q("[data-sskip]")) { togglePref("showSkipped"); return; }
  if (q("[data-sdue]")) { togglePref("showDue"); return; }
  const dy0 = q("[data-day]"); if (dy0) { if (e.detail >= 2) { S.sview = "day"; moveSdate(dy0.dataset.day); } else { pickWkDay(dy0.dataset.day); render(); } return; } // 週表示の日付の見出し: 押すとその日を選び、ダブルクリック（2 回目の click）で、その日の日表示
  const rts = q("[data-retimesave]"); // 枠の日付・開始・終了を入力で直す。欄の値は押したときに読み、失敗しても欄は描き直さない（打った値を残す）
  if (rts) {
    const box = rts.closest(".inl"), date = box.querySelector('[data-rt="date"]')?.value.trim() ?? "";
    if (!isDate(date)) { badField(box.querySelector('[data-rt="date"]'), date ? "日付の形が正しくありません（2026-10-20 の形）" : "日付が空です"); return; }
    const tf = readTimeField(box, "rt");
    if (tf.error) { showTfError(box, tf.error); return; }
    const slot = { date, start: tf.start, end: tf.end };
    const sid = rts.dataset.retimesave; let warn;
    const edit = (d) => { const r = retimeSession(d, sid, slot, now); warn = r.warning; return r.data; };
    try { edit(S.data); } catch (e) { toast(e.message); return; }
    if (apply(edit, null, { quiet: true })) { const s = allSessions(S.data).find((x) => x.id === sid); closeCard(); render(); toast(`${taskTitle(s?.taskId)} の時刻を ${s?.start}–${s?.end} に直しました${warn ? `(${warn})` : ""}`); } // 終了は、開始に合わせて動いたあとの値（保存した枠）で言う
    return;
  }
// 「予定どおり」: 予定の開始と長さを時刻の部品へ入れる（日付は変えない）。連動は、部品の input の処理に任せる
  const dss = q("[data-delsess]"); // 予定変更の「この枠を削除」（確認なし）: 押すとすぐ、この枠だけを消す（タスクは候補へ戻る）。消えた枠のその場入力は render() が閉じる
  if (dss) { const s = allSessions(S.data).find((x) => x.id === dss.dataset.delsess); if (s) removeSelectedSession(s); else render(); return; }
  if (q("[data-retimecancel]")) { closePanes(); render(); return; }
  const afs = q("[data-actfixsave]"); // 実績修正の保存。予定の枠の実績は recordSlotActual（setActual の規則）、実績だけの枠は retimeSession。欄の値は押したときに読み、失敗しても欄は描き直さない（打った値を残す）
  if (afs) {
    const box = afs.closest(".inl"), date = box.querySelector('[data-af="date"]')?.value.trim() ?? "";
    if (!isDate(date)) { badField(box.querySelector('[data-af="date"]'), date ? "日付の形が正しくありません（2026-10-20 の形）" : "日付が空です"); return; }
    const tf = readTimeField(box, "af");
    if (tf.error) { showTfError(box, tf.error); return; }
    const sid = afs.dataset.actfixsave, s = allSessions(S.data).find((x) => x.id === sid), slot = { date, start: tf.start, end: tf.end }; // 書き方は、行の種別でなく、実際の枠の種別で分ける
    if (!s) { closePanes(); render(); return; }
    const edit = (d) => saveWlActual(d, sid, slot, now).data; // 予定の枠の実績は recordSlotActual、実績だけの枠は retimeSession（Done・完了したプロジェクトのタスクも通す。稼働タブと同じ）
    try { edit(S.data); } catch (e) { toast(e.message); return; }
    if (apply(edit, null, { quiet: true })) { closeCard(); render(); toast(`${taskTitle(s.taskId)} の実績を ${slot.start}–${slot.end} に直しました`); }
    return;
  }
  if (q("[data-actfixcancel]")) { closePanes(); render(); return; }
  const acr = q("[data-actremove]"); // 実績修正の欄の「実績を外す」（確認なし）: 予定の枠の実績は actual だけを外し（clearActual）、実績だけの枠は枠ごと消す（removeSession）。種別は実際の枠で分ける
  if (acr) {
    const s = allSessions(S.data).find((x) => x.id === acr.dataset.actremove);
    if (s) {
      if (apply((d) => removeWlActual(d, s.id, now), null, { quiet: true })) { closePanes(); render(); toast(`${taskTitle(s.taskId)} の実績を外しました`); }
    } else render();
    return;
  }
  const mfs = q("[data-mtgfixsave]"); // 会議の実績修正の保存（confirmed と actual を書く）。失敗しても欄は描き直さない
  if (mfs) {
    const box = mfs.closest(".inl"), id = mfs.dataset.mtgfixsave, tf = readTimeField(box, "af");
    if (tf.error) { showTfError(box, tf.error); return; }
    const upd = S.data.events.find((m) => m.id === id)?.confirmed === true, edit = (d) => setMeetingActual(d, id, { start: tf.start, end: tf.end }, now);
    try { edit(S.data); } catch (e) { toast(e.message); return; }
    if (apply(edit, null, { quiet: true })) { closeCard(); render(); toast(upd ? "会議の実績を更新しました" : "会議の実績を入れました"); }
    return;
  }
  const mcl = q("[data-mtgclear]"); // 会議の実績修正の欄の「実績を消す」（確認なし）: 会議の実績を消す（actual を外し、confirmed を false に戻す）
  if (mcl) {
    const id = mcl.dataset.mtgclear;
    if (apply((d) => clearMeetingActual(d, id), null, { quiet: true })) { closePanes(); render(); toast("会議の実績を消しました"); }
    return;
  }
  const msk = q("[data-mtgskip]"); // 会議の「参加しない」。設定「参加しない会議を表示」が切でも、直後の行は残す（S.mtgSkipped。画面だけ）。右の列も描き直す
  if (msk) {
    const id = msk.dataset.mtgskip;
    if (apply((d) => updateMeeting(d, id, { skip: true }), null, { quiet: true })) { S.mtgSkipped.add(id); closePanes(); render(); toast("参加しない会議にしました。稼働に数えず、作業枠と重なっても注意しません"); }
    return;
  }
  const mus = q("[data-mtgunskip]"); // 「参加に戻す」
  if (mus) { const id = mus.dataset.mtgunskip; if (apply((d) => updateMeeting(d, id, { skip: false }), null, { quiet: true })) { closePanes(); render(); toast("参加する会議に戻しました"); } return; }
  if (q("[data-bulkact]")) { clearSel(); S.bulkAct = bulkActTargets(S.data, now).targets.map((x) => x.id); render(); return; } // 確認を開くだけ（データは変えない）。一覧に出した枠の ID を持ち、実行はその枠だけにする
  const bk = q("[data-bulkactok]"); // 今日の未確認の作業枠を、予定どおりの実績にする。対象は、確認を開いて一覧に出した枠（S.bulkAct）で、書くかどうかの判定は編集関数の中で（競合の当て直しでも）やり直す
  if (bk) {
    const ids = Array.isArray(S.bulkAct) ? S.bulkAct : [];
    let r;
    S.bulkAct = false;
    if (apply((d) => { r = confirmSlotsAsPlanned(d, ids, now); return r.data; }, null, { quiet: true })) { render(); toast(r.count ? `今日の未確認の作業枠 ${r.count} 件を、予定どおりの実績にしました` : "実績にする未確認の枠はありませんでした"); }
    return;
  }
  if (q("[data-bulkactno]")) { S.bulkAct = false; render(); return; }
  if (cleared) render();
});

let noBlockClickUntil = 0; // ドラッグ・つまみの操作の直後の click では、枠の押下（編集の窓・週表示の日の選択）をしない（この時刻まで）
/** 週表示で選ぶ日（S.wkDay。カレンダーの下の「選んだ日の予定」）を day にする（日表示へは切り替えない）。変わったら、開いている欄・確認を閉じて true（描き直しは呼び手） */
function pickWkDay(day) {
  if (day === S.wkDay) return false;
  S.wkDay = day; closePanes();
  return true;
}

/** 行の日: 日表示は見ている日、週表示は選んだ日（カレンダーの下の「選んだ日の予定」） */
const rowDay = () => (S.sview === "week" ? S.wkDay : S.sdate);
/** 見ている日（S.sdate）を動かす。右の領域の欄・確認は閉じる（下書きは残さない）。「参加しない」を押した直後の行と、行の強調も消す */
function moveSdate(date) {
  S.sdate = date;
  closePanes(); S.mtgSkipped = new Set();
  render();
}

/** 右の列の候補の週を動かす（カレンダーの週は動かさない。今日へ・催促の入力欄は閉じる） */
function moveTodoWeek(week) {
  S.todoWeek = week; S.tdPlan = null; S.tdChase = null;
  render();
}

/** 「今日へ」の入力欄を、そのタスクの行の下に開く（「今日へ」「もう 1 枠入れる」のボタン）。ほかの入力欄（催促・予定変更・実績修正・タスク追加）は閉じる。タスク追加もここで閉じる */
function openPlan(id) {
  openOnly("tdPlan", { key: id, ...planDefault(clock(), S.sdate) }); S.focusSel = '[data-tp="start"]';
  render();
}

/** 催促の入力欄を、そのタスクの行の下に開く。ほかの入力欄（今日へ・予定変更・実績修正・タスク追加）は閉じる。初期値は、done が 3 日後、edit が今の待ち先と回答予定日 */
function openChase(id, mode) {
  const w = S.data.tasks.find((t) => t.id === id)?.waitingOn;
  openOnly("tdChase", { key: id, mode, days: 3, party: w?.party ?? "", expected: w?.expected ?? "" });
  S.focusSel = mode === "done" ? '[data-ch="days"]' : '[data-ch="party"]';
  render();
}

/** 催促の入力欄（.tdchaseform）の値 → S.tdChase（{ key, mode, days, party, expected }）。その種類にない欄は、前の値のまま */
function tdChaseDraft(form, key, mode) {
  const f = (k) => form?.querySelector(`[data-ch="${k}"]`)?.value;
  const old = S.tdChase?.key === key ? S.tdChase : {};
  return { key, mode, days: f("days") !== undefined ? +f("days") : old.days ?? 3, party: f("party") ?? old.party ?? "", expected: f("expected") ?? old.expected ?? "" };
}

/** 「今日へ」の入力欄（.tdplan）の値 → S.tdPlan（{ key, start, minutes }） */
function tdPlanDraft(form, key) {
  const f = (k) => form?.querySelector(`[data-tp="${k}"]`)?.value ?? "";
  return { key, start: f("start"), minutes: parseLength(f("len")) ?? (S.tdPlan?.key === key ? S.tdPlan.minutes : 60) };
}

/** 稼働の入力欄（.inl。日付と時刻の部品 wf）の値を { date, start, end } で返す。正しくないときは、欄に出して null */
function readWlSlot(box) {
  const dateEl = box.querySelector('[data-wf="date"]'), date = dateEl?.value.trim() ?? "";
  if (!isDate(date) || dateEl.classList.contains("bad")) { badField(dateEl, date ? "日付の形が正しくありません（2026-10-20 の形）" : "日付が空です"); return null; }
  const tf = readTimeField(box, "wf");
  if (tf.error) { showTfError(box, tf.error); return null; }
  return { date, start: tf.start, end: tf.end };
}

/** 稼働の保存・外す・足すのあと: 直す・足す・会議の入力だけを閉じ（一覧と編集の状態は残す）、整合を取り直し（自分の操作でタスクが表から消えても黙って外す）、描き直して focusSel へフォーカスを戻す。warning（会議と重なるなど）があれば出す */
function wlAfterEdit(focusSel, warning) {
  S.wlEdit = reconcileWl(S.data, { ...S.wlEdit, fix: null, add: null, other: null, mtg: null }, periodRange(S.wperiod, S.wdate), { own: true, today: clock().date }).wl;
  S.focusSel = focusSel; render();
  if (warning) toast(warning);
}

/** 時刻の部品の入力エラーを、部品の赤い文（tf-err）に出す。保存はしない */
function showTfError(box, msg) {
  const tf = box.classList.contains("tfield") ? box : box.querySelector(".tfield");
  tf.querySelector("[data-tf-err]").textContent = msg;
}

/** 入力エラー: 通知に欄の名前つきの文言を出し、その欄を赤くして（日付欄は din.bad、ほかは in.bad）、フォーカスを移す。次に打つ・選ぶと赤を外す */
function badField(el, msg) {
  toast(msg);
  if (!el) return;
  el.classList.add("bad");
  el.addEventListener("input", () => el.classList.remove("bad"), { once: true });
  el.addEventListener("change", () => el.classList.remove("bad"), { once: true });
  el.focus();
}

/** 入力の検査: items = [[セレクタ, 欄の名前, 正しいか, 打った値]]。最初の悪い欄を、空なら「…が空です」、形が悪ければ「…の形が正しくありません」で知らせ（badField）、真を返す。全部よければ偽 */
function firstBad(root, items) {
  const bad = items.find((x) => !x[2]);
  if (!bad) return false;
  badField(root.querySelector(bad[0]), bad[3] ? `${bad[1]}の形が正しくありません` : `${bad[1]}が空です`);
  return true;
}

/** 窓のタスク追加の確定。検査の誤り・保存できない理由は、窓の中（data-ap-alert）に出し、該当の欄を赤くしてフォーカスし、窓を残す（窓が開いている間、トーストは窓の下に隠れる）。
 *  keepOpen: 「追加して続ける」。窓の中身は差し替えず、件名だけ空にして、窓の中に知らせる。プロジェクトなしなら、候補の依頼を同じ保存で積む */
function submitTaskAdd({ keepOpen }) {
  const el = (k) => addpop.querySelector(`[data-ap="${k}"]`);
  const alertEl = addpop.querySelector("[data-ap-alert]"), statusEl = addpop.querySelector("[data-ap-status]");
  for (const f of addpop.querySelectorAll("[aria-invalid]")) { f.removeAttribute("aria-invalid"); f.classList.remove("bad"); }
  alertEl.hidden = true; statusEl.hidden = true;
  const fail = (field, msg) => {
    alertEl.textContent = msg; alertEl.hidden = false;
    const f = el(field);
    if (!f) return;
    f.classList.add("bad"); f.setAttribute("aria-invalid", "true");
    const clear = () => { f.classList.remove("bad"); f.removeAttribute("aria-invalid"); };
    f.addEventListener("input", clear, { once: true }); f.addEventListener("change", clear, { once: true });
    f.focus();
  };
  const form = { title: el("title").value, projectId: el("projectId").value, start: el("start").value, due: el("due").value };
  const err = taskAddError(S.data, form);
  if (err) { fail(err.field, err.error); return; }
  const { input } = urgentInput(form);
  const suggest = !input.projectId && store.hasFile, now = nowIso(); // プロジェクトなしなら、候補の依頼を同じ保存で積む（依頼はファイルへの直接保存が要る）
  let id = null; // 追加したタスクの ID（保存の競合で当て直すと、取り直される）
  const edit = (d) => { const a = addTaskFull(d, input); id = a.id; return suggest ? submitProjectSuggestion(a.data, a.id, now) : a.data; };
  try { edit(S.data); } catch (e) { fail("title", e.message); return; }
  if (!apply(edit, null, { quiet: true })) return;
  render();
  const msg = `「${input.title}」を追加しました${suggest ? "。候補の提案を待っています" : ""}`;
  if (keepOpen) {
    el("title").value = ""; statusEl.textContent = msg; statusEl.hidden = false; el("title").focus();
    return;
  }
  closeAddPop();
  toast(msg, 8000, { label: "見る", run: () => { // 追加したタスクのリストの行へ（[data-goto] と同じ）。検索・状態の絞り込みで隠れないよう解除する
    const t = S.data.tasks.find((x) => x.id === id);
    if (!t) return;
    S.tpop = null; clearSel(); S.tq = ""; S.tstatus = "";
    S.filter = t.projectId ?? "none"; S.screen = "list"; S.hlId = t.id; S.focusSel = `#f-${t.id}-t`; S.resetScroll = true; render();
  } });
}

/** 窓のプロジェクト追加の確定。submitTaskAdd と同じ順（先に edit(S.data) を試す → 窓の中に出す → apply）。成功したら窓を閉じ、「見る」でそのプロジェクトのリストへ */
function submitProjectAdd() {
  const el = (k) => addpop.querySelector(`[data-ap="${k}"]`);
  const alertEl = addpop.querySelector("[data-ap-alert]");
  for (const f of addpop.querySelectorAll("[aria-invalid]")) { f.removeAttribute("aria-invalid"); f.classList.remove("bad"); }
  alertEl.hidden = true;
  const fail = (field, msg) => {
    alertEl.textContent = msg; alertEl.hidden = false;
    const f = el(field);
    if (!f) return; // 欄名の無い誤り（プロジェクトが 675 個の上限）
    f.classList.add("bad"); f.setAttribute("aria-invalid", "true");
    const clear = () => { f.classList.remove("bad"); f.removeAttribute("aria-invalid"); };
    f.addEventListener("input", clear, { once: true }); f.addEventListener("change", clear, { once: true });
    f.focus();
  };
  const name = el("name").value.trim(), start = el("start").value.trim(), due = el("due").value.trim();
  let id = null; // 追加したプロジェクトの ID（保存の競合で当て直すと、取り直される）
  const edit = (d) => { const r = addProjectFull(d, { name, start, due }); id = nextProjectId(d); return r; };
  try { edit(S.data); } catch (e) { fail(e.field, e.message); return; }
  if (!apply(edit, null, { quiet: true })) return;
  render();
  closeAddPop();
  toast(`「${name}」を追加しました`, 8000, { label: "見る", run: () => { // 追加したプロジェクトのリストの行へ（addProjectNow と同じ）。検索・状態の絞り込みで隠れないよう解除する
    if (!S.data.projects.some((p) => p.id === id)) return;
    S.tpop = null; clearSel(); S.tq = ""; S.tstatus = "";
    S.filter = id; S.screen = "list"; S.resetScroll = true; S.focusSel = `[data-pf="name"][data-pid="${id}"]`; render();
  } });
}

/* ---------- 作業中（開始・終了・取り消す・切り替え） ---------- */
/** 押した時刻 c（clock()）を 15 分に切り下げた { date, time }。押した時点で 1 回だけ取り、保存の編集に値で渡す */
function flooredAt(c) {
  return { date: c.date, time: floorQuarter(c.time) };
}
/** 押した時点の作業中（値で写す）。編集の expect に渡し、競合の当て直しで、最新のファイルの作業中と比べる（違えば Error で、競合のバナー） */
function seenRun() {
  return S.data.running ? { ...S.data.running } : null;
}
/** 開始・切り替えの対象（{ kind: "task", taskId } か { kind: "meeting", eventId }）の件名 */
const targetTitle = (target) => (target.kind === "meeting" ? S.data.events.find((m) => m.id === target.eventId)?.title ?? target.eventId : taskTitle(target.taskId));
/** 通知の文に、実績にしなかった分の通知（notes）を「。」でつなぐ */
const runMsg = (msg, notes) => [msg, ...notes].join("。");

/** 「開始」。押した時点で条件を確かめ直す。ほかの作業中があれば、切り替えの確認（S.askSwitch）を、上の固定の段に出す（別の「開始」を押すと差し替わる）。slotId は、タイムスケジュールの枠から押したときの枠 ID */
function startRun(target, slotId) {
  const now = clock(), floored = flooredAt(now);
  const ok = canStart(S.data, target, now);
  if (!ok.ok) { toast(ok.reason); render(); return; }
  if (S.data.running) {
    const p = switchPreview(S.data, target, floored);
    if (!p.canSwitch) { toast(p.text); render(); return; } // 前の作業が「取り消す」だけの状態など: 確認は出さず、次も開始しない
    S.pendingWait = S.pendingDone = null; openOnly("askSwitch", { target, slotId, floored }); render(); return; // 作業中の帯のカード（待ち先・Done の確認）は閉じ、入力途中の値を捨てる（同時に開くのは 1 つ）
  }
  const expect = seenRun();
  if (apply((d) => startRunning(d, target, floored, { slotId, expect }), `「${targetTitle(target)}」を ${floored.time} から作業中にしました`)) showRunningRow();
}

/** 日表示の時間軸の下端の「これより後に N 件」: 見える下端（belowLimit。時間軸の下端が窓の下端から下端の依頼の帯（.ib-bar）を引いた位置より下なら、帯の上端。下端が見えているなら、時間軸の下端）より下に上端がある枠・会議を数える。参加しない会議・作業中の枠は数えない。0 件なら帯を隠す。週表示は帯が無いので何もしない */
function updateBelow() {
  const bar = view.querySelector(".tl-more");
  if (!bar) return;
  const body = view.querySelector(".cal-body");
  const ib = document.querySelector(".ib-bar")?.offsetHeight ?? 0; // 画面の下端に固定の「Claude Code に依頼する」の帯（.ib）の分だけ、帯を上げる
  bar.style.bottom = `${ib}px`;
  const limit = belowLimit({ innerHeight: window.innerHeight, ib, bodyBottom: body.getBoundingClientRect().bottom, barH: 36 }); // 帯が出ているかによらず同じ値（出入りで揺れない）
  const items = [...body.querySelectorAll(".blk[data-blk]")]
    .filter((b) => !b.matches('.skip, [data-runblk]'))
    .map((b) => ({ key: b, top: b.getBoundingClientRect().top }));
  const { n, first } = belowCount(items, limit);
  bar.hidden = n === 0;
  bar.querySelector("b").textContent = n;
  bar._first = first;
}
let belowQueued = false;
function queueBelow() { if (!belowQueued) { belowQueued = true; requestAnimationFrame(() => { belowQueued = false; updateBelow(); }); } } // スクロール・リサイズの間は、1 フレームに 1 回だけ数える

/** 開始・切り替えの直後だけ: 日表示は、時間軸の作業中の枠（data-runblk。今日の日表示だけにある）が見えるよう、ページと時間軸の横スクロールを動かす。週表示は、見ている日（行の日）が作業中の日なら、選んだ日の予定の作業中の行を見せる */
function showRunningRow() {
  if (S.sview === "day") { view.querySelector(".cal-body [data-runblk]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
  if (rowDay() !== S.data.running?.date) return;
  view.querySelector(".tdlist>li.running")?.scrollIntoView({ block: "nearest" });
}

/** 「終了」（行・日表示の枠・作業中のブロック）。開始〜押した時刻の切り下げを実績にする。Done の確認は出さない */
function finishRun() {
  const now = clock(), floored = flooredAt(now), info = runningInfo(S.data, now);
  if (!info) { toast("作業中はありません"); render(); return; }
  if (!info.canFinish) { toast(info.reason); render(); return; }
  const expect = seenRun();
  let r;
  if (apply((d) => (r = finishRunning(d, floored, { expect })).data, null, { quiet: true })) {
    dropPaneAsks(info);
    render();
    toast(runMsg(r.wrote ? `「${info.title}」の実績を入れました` : `「${info.title}」の作業中を終えました`, r.notes));
  }
}

/** 「取り消す」。確認なしで作業中を捨てる（実績は残らない） */
function cancelRun() {
  const info = runningInfo(S.data, clock());
  if (!info) { toast("作業中はありません"); render(); return; }
  const expect = seenRun();
  if (apply((d) => cancelRunning(d, { expect }), `「${info.title}」の作業中を取り消しました`, { quiet: true })) { dropPaneAsks(info); render(); }
}

/** 「終了」「取り消す」で作業中の欄が閉じるので、欄の中に出していた、そのタスクの確認（Done の確認・待ち先の入力）を捨てる（閉じたあと、行の下に出し直さない） */
function dropPaneAsks(info) {
  if (info.kind !== "task") return;
  if (S.pendingDone?.id === info.id) S.pendingDone = null;
  if (S.pendingWait === info.id) S.pendingWait = null;
}

/** 切り替えの確認の「終了して開始する」。押した時刻の切り下げが確認の時刻と違えば（15 分の境目をまたいだ）、実行せず、新しい時刻で確認を出し直す。Done の確認は出さない */
function switchRun() {
  const ask = S.askSwitch;
  if (!ask) { render(); return; }
  const now = clock(), floored = flooredAt(now);
  if (floored.date !== ask.floored.date || floored.time !== ask.floored.time) { S.askSwitch = { ...ask, floored }; render(); toast(`時刻が ${floored.time} に進んだので、確認を出し直しました`); return; }
  S.askSwitch = null;
  const ok = canStart(S.data, ask.target, now), p = switchPreview(S.data, ask.target, floored);
  if (!ok.ok) { toast(ok.reason); render(); return; }
  if (!p.canSwitch) { toast(p.text || "作業中はありません"); render(); return; }
  const prev = runningInfo(S.data, now);
  const expect = seenRun();
  let r;
  if (apply((d) => (r = switchRunning(d, ask.target, floored, { expect, slotId: ask.slotId })).data, null, { quiet: true })) {
    dropPaneAsks(prev);
    render();
    showRunningRow();
    toast(runMsg(`「${prev.title}」を終了し、「${targetTitle(ask.target)}」を ${floored.time} から作業中にしました`, r.notes));
  }
}

/** 確認の対象が、もう確認の条件を満たさない（Done になった・消えたなど）ときは、確認の状態も捨てる（あとで条件が戻っても、古い確認を出さない） */
function dropStaleAsk() {
  S.pendingClose = S.data ? S.pendingClose.map((a) => ({ ...a, to: projectCloseTo(S.data, a.projectId) })).filter((a) => a.to) : []; // プロジェクトの確認: 状態が変わった・未完了が戻った・消えたら捨てる。行き先は、いまのデータで決め直す
  if (S.pendingDone?.stage === "last") { // 最後のチェックの確認: チェックを外した・項目を足した（未チェックが 0 件でない）、Done になった、消えたら捨てる
    const t = S.data?.tasks.find((x) => x.id === S.pendingDone.id);
    if (!t || isClosed(t) || !allChecked(t)) S.pendingDone = null;
  }
}

/** 完了したプロジェクトのタスク・プロジェクトに紐づく、開いている入力欄と確認を閉じる（画面の操作でも、読み直しでも、次の描き直しで）。ガントの窓（S.tpop）は、読み取り専用で開けるので閉じない */
function dropLockedStates() {
  if (!S.data) return;
  const tl = (id) => { const t = id ? S.data.tasks.find((x) => x.id === id) : null; return !!t && isTaskLocked(S.data, t); };
  const te = (id) => { const t = id ? S.data.tasks.find((x) => x.id === id) : null; return !!t && !!editLockReason(S.data, t); }; // Done のタスクも含む（Done にするときの確認・削除の確認・待ち先は、Done にする流れなので除く）
  const pc = (pid) => isProjectClosed(S.data.projects.find((p) => p.id === pid));
  if (te(S.tdPlan?.key)) S.tdPlan = null;
  if (te(S.tdChase?.key)) S.tdChase = null;
  if (S.sview !== "day" && sessLocked(S.rtOpen)) S.rtOpen = null; // 日表示の浮かぶカードは閉じず、読み取り専用で開く（入力・保存・削除・外すを disabled にして理由を title に。SPEC day-timeline 受入 11）
  if (tl(S.pendingDone?.id)) S.pendingDone = null;

  if (tl(S.pendingWait)) S.pendingWait = null;

  if (pc(S.addAt?.pid)) S.addAt = null;
  if (pc(S.msAdd?.pid)) S.msAdd = null;
}

/** 状態の変更（リストの select・編集の窓）。待ち先・未来の予定枠の確認が要るときは、確認待ちにする */
function changeStatus(id, status) {
  S.pendingDone = null; S.pendingWait = null; // 選び直したら、前の確認（Done の警告・待ち先の入力）を外す。要るときは下で立て直す
  const t = S.data.tasks.find((x) => x.id === id);
  if (status === "Waiting" && !t.waitingOn?.party) { S.pendingWait = id; S.focusSel = `[data-waitparty="${id}"]`; render(); return; }
  const { open, future } = planDone(S.data, id, status, clock());
  // 未チェックの項目がある（Done のとき）、または未来の予定枠を消す（Done のとき）なら、確認する。先にチェックの警告、次に予定枠
  if (open.length || future.length) { S.pendingDone = { id, status, n: future.length, future, open, stage: open.length ? "check" : "future", checkAll: false }; render(); return; }
  setStatus(id, status, []);
}

/** かんばんのカードを列へ落とした。確認（待ち先・Done の警告・未来の予定枠）が要るときは、落とした位置に編集の窓を開いて、その中で確定するまで状態を変えない。要らなければ、窓を開かずにすぐ変える */
function dropToColumn(id, status, x, y) {
  const t = S.data.tasks.find((o) => o.id === id);
  if (!t || t.status === status) return;
  S.tpop = { id, x, y };
  changeStatus(id, status);
  if (!S.pendingWait && !S.pendingDone) { S.tpop = null; render(); }
}

function setStatus(id, status, future, checkAll = false) {
  const kept = status === "Done" || status === "Cancelled" ? runningPlanned(S.data, id, clock()).length : 0; // 完了にしても進行中の枠は残る
  const keptMsg = kept ? `。進行中の枠 ${kept} 件は残しました（終わったら、スケジュールで実績を入れます）` : "";
  const n0 = S.data.tasks.length;
  const doneMsg = future.length ? `${taskTitle(id)} の状態を ${status} にしました。未来の予定の枠 ${future.length} 件を解除しました${keptMsg}` : `変更を保存しました${keptMsg}`;
  const before = S.data;
  const wasRunning = S.data.running?.kind === "task" && S.data.running.taskId === id; // 作業中のタスクを Done にしたときは、完了の確認を積まない（積んで承認すると、タスクが閉じて作業中の実績を残せなくなる）
  if (apply((d) => {
    return applyStatus(d, id, status, { future, checkAll }, clock().date); // Done の副作用（チェック・予定の枠の解除・定例の次回）は、一括操作と共通
  }, doneMsg, { rows: true }) && !wasRunning && queueClose(before)) render();
  if (S.data.tasks.length > n0) {
    const sp = S.data.tasks.find((x) => x.id === S.data.tasks.find((y) => y.id === id).repeat.spawned);
    toast(`${doneMsg}。次回（期限 ${fmtMD(sp.due)}）を作りました`);
  }
}

/** リストの一括操作の帯の確定。種類: status・shift（+N 日）・date（日付を指定）・project・clear。入力の誤りは、欄の名前つきで赤くしてフォーカス（badField）。保存は 1 回で、除いたタスクは件名と理由を通知に出す */
function bulkRun(kind) {
  if (kind === "clear") { S.sel.clear(); render(); return; }
  const f = (k) => view.querySelector(`[data-bkv="${k}"]`)?.value ?? "";
  let op;
  if (kind === "status") op = { kind: "status", status: f("status") };
  else if (kind === "shift") {
    if (firstBad(view, [['[data-bkv="days"]', "日数", /^[1-9]\d*$/.test(f("days").trim()), f("days").trim()]])) return;
    op = { kind: "dueShift", days: Number(f("days").trim()) };
  } else if (kind === "date") {
    if (firstBad(view, [['[data-bkv="date"]', "日付", isDate(f("date")), f("date").trim()]])) return;
    op = { kind: "dueTo", date: f("date") };
  } else {
    if (firstBad(view, [['[data-bkv="project"]', "移し先のプロジェクト", !!f("project"), f("project")]])) return;
    op = { kind: "project", projectId: f("project") === "none" ? null : f("project") };
  }
  const ids = [...S.sel], now = clock();
  const r = bulkUpdate(S.data, ids, op, now);
  const skip = r.skipped.length ? `。除いたもの: ${r.skipped.map((s) => `${taskTitle(s.id)}（${s.reason}）`).join("、")}` : "";
  const done = (n) => ({ status: `${n} 件を ${op.status} にしました`, dueShift: `${n} 件の期限を +${op.days} 日にしました`, dueTo: `${n} 件の期限を ${op.date} にしました`, project: `${n} 件のプロジェクトを変えました` })[op.kind];
  const ms = Math.min(20000, 3200 + skip.length * 120); // 除外の報告は、文字数に比例して長く出す（読み切れるように）
  if (r.data === S.data) { toast(`変えられるタスクがありませんでした${skip}`, ms); return; } // 全部が除外のとき: 保存しない
  const before = S.data;
  if (apply((d) => bulkUpdate(d, ids, op, now).data, `${done(ids.length - r.skipped.length)}${skip}`, { ms }) && op.kind === "status" && queueClose(before)) render();
}

/** 画面でタスクの状態を変えたあと（before → いまの S.data）、未完了が 0 件になったプロジェクトの完了の確認を積む。同じプロジェクトの古い確認は置き換える。
 *  呼ぶのは setStatus・一括の状態だけ（apply の中では判定しない: inbox の承認・規則・削除では出さない）。積んだら true（呼び手が描き直す） */
function queueClose(before) {
  const asks = projectCloseAsks(before, S.data);
  if (!asks.length) return false;
  S.pendingClose = [...S.pendingClose.filter((x) => !asks.some((a) => a.projectId === x.projectId)), ...asks];
  S.closeNew = true; // 次の描き直しの最後に、画面の先頭（確認の位置）へ戻す
  return true;
}

function submitWait(id) {
  const input = view.querySelector(`[data-waitparty="${id}"]`);
  const party = input.value.trim();
  if (!party) { badField(input, "待ち先が空です"); return; }
  const exp = view.querySelector(`[data-waitexp="${id}"]`);
  if (exp && !normalizeDateField(exp)) return; // 読めない日付は、通知して止める（待ち先の入力は残る）
  const expected = exp?.value || undefined;
  S.pendingWait = null;
  apply((d) => updateTask(d, id, { status: "Waiting", waitingOn: { party, since: clock().date, ...(expected ? { expected } : {}) } }, clock().date), `${taskTitle(id)} を Waiting にしました`);
}

/* ---------- 入力の変更 ---------- */
// 入力欄から次の欄へ移るとき、フォーカスの移動が終わってから描き直す(先に描き直すと移動先が消える)
/** チェックリストの追加欄の確定（Enter）。空は、何もしない */
function submitCkAdd(el) {
  const text = el.value.trim(), id = el.dataset.ckadd;
  if (!text) return;
  S.focusSel = `[data-ckadd="${id}"]`;
  apply((d) => addChecklistItem(d, id, text));
}
/** 日本語入力の変換中か（変換を確定する Enter。isComposing が false になったあとの keydown は keyCode 229 で来る）。Enter で確定する欄は、これが真のとき確定しない */
const imeActive = (e) => e.isComposing || e.keyCode === 229;
/**
 * 日付の欄（data-date）の確定: 打った文字（2026/10/20・20261020 など）を YYYY-MM-DD に直して el.value に入れる（以後の処理は、いつも YYYY-MM-DD を読む）。
 * 読めないときは、元の値に戻して通知し、false を返す（呼び出し側が、その確定を止める）。空は、欄ごとの扱いのまま通す
 */
function normalizeDateField(el) {
  const v = el.value.trim();
  if (!v) { el.value = ""; return true; }
  const iso = parseDateInput(v);
  if (iso) { el.value = iso; return true; }
  el.value = el.defaultValue;
  el.classList.add("bad");
  setTimeout(() => el.classList.remove("bad"), 1600);
  toast("日付は 2026/10/20 の形で入力してください");
  return false;
}
// 日付の欄の確定は、ほかの change の処理より先に（キャプチャ段階で）直す。読めない値は、ほかの処理に渡さない。
// 「📅」で選んだ日（隠れた日付の欄 .dpick-in の change）は、文字の欄に写して、文字の欄の change として流す
const dateChangeCapture = (e) => {
  const el = e.target;
  if (el.matches?.(".dpick-in")) {
    e.stopImmediatePropagation();
    const field = el.closest(".dfield")?.querySelector("[data-date]");
    if (field && el.value) { field.value = el.value; field.dispatchEvent(new Event("change", { bubbles: true })); }
    return;
  }
  if (el.matches?.("[data-date]") && !normalizeDateField(el)) e.stopImmediatePropagation();
};
// Enter で確定する欄（休み・営業日の追加）も、先に日付を直す
const dateEnterCapture = (e) => {
  if (e.key !== "Enter" || imeActive(e) || !e.target.matches?.("[data-date]")) return;
  if (!normalizeDateField(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
};
// 「📅」: 隠れた日付の欄に今の値を入れて、ブラウザの日付の選択を開く（showPicker が使えないときは、その欄を押す）
const datePickCapture = (e) => {
  const b = e.target.closest?.("[data-datepick]");
  if (!b) return;
  e.stopImmediatePropagation();
  const box = b.closest(".dfield"), pick = box.querySelector(".dpick-in"), field = box.querySelector("[data-date]");
  pick.value = parseDateInput(field.value) ?? "";
  try { pick.showPicker(); } catch { pick.focus(); pick.click(); }
};
const onChangeSoon = (e) => { const el = e.target; setTimeout(() => onChange(el), 0); };
// view と #addpop（#view の外の dialog）で、同じ入力の処理を共有する
for (const root of [view, addpop]) {
  root.addEventListener("change", dateChangeCapture, true);
  root.addEventListener("keydown", dateEnterCapture, true);
  root.addEventListener("click", datePickCapture, true);
  root.addEventListener("change", onChangeSoon);
}
// 「＋前のタスク」の候補は、欄を開いたときに、共有の datalist へ入れる（行ごとに全タスクを描くと、タスクが数百件でリストが重くなる）
view.addEventListener("focusin", (e) => {
  const el = e.target;
  if (el.dataset?.addpre === undefined) return;
  let dl = document.getElementById("predlist");
  if (!dl) { dl = document.createElement("datalist"); dl.id = "predlist"; document.body.appendChild(dl); }
  dl.innerHTML = predOptionsHtml(S.data, el.dataset.addpre, el.dataset.predids !== "0");
});
// 設定タブの節の開閉は、描き直さずに記録して保存する（toggle はバブリングしないので、キャプチャで受ける）。描き直しでは S.settingsClosed から開閉を復元する
view.addEventListener("toggle", (e) => {
  const el = e.target;
  if (el.matches("details[data-wkfold]")) { S.wkPlanOff = !el.open; return; } // 週表示の「選んだ日の予定」の開閉（画面だけ。次の描き直しでも保つ。描き直さない）
  if (!el.matches("details[data-fold]")) return;
  const id = el.dataset.fold;
  if (S.settingsClosed.includes(id) === !el.open) return; // 記録と同じ（描画時に open の節で発火する toggle など）
  S.settingsClosed = el.open ? S.settingsClosed.filter((x) => x !== id) : [...S.settingsClosed, id];
  saveSettingsClosed(S.settingsClosed);
}, true);

/** 設定タブの基本の設定を保存する。不正な値は通知して、入力を元に戻す */
function changeSetting(el) {
  const k = el.dataset.set;
  if (CALENDAR_FILTER_KEYS.includes(k)) { // 予定表の取り込みの除外設定（カンマ区切り）。成功したら描き直さず、保存された値（空の項目を除いたもの）を入力欄に出す
    apply((d) => updateSettings(d, { [k]: el.value }), "設定を保存しました", { quiet: true });
    el.value = (Array.isArray(S.data.settings?.[k]) ? S.data.settings[k] : []).join(", ");
    el.closest("tr")?.querySelectorAll(".note.err").forEach((n) => n.remove());
    refreshFoldBadge(el.closest("details[data-fold]")); // 閉じた節の見出しの「注意 N 件」も数え直す
    return;
  }
  if (k === "countWeekendsAndHolidays") { apply((d) => updateSettings(d, { countWeekendsAndHolidays: el.checked }), "設定を保存しました"); return; } // 描き直して、祝日・休みの節の説明を切り替える
  let patch;
  if (k === "waitingLongDays") patch = { waitingLongDays: Number(el.value) };
  else patch = { labels: { [k.slice("label-".length)]: el.value } }; // label-group / label-subgroup
  // 成功したら描き直さない（描き直すとフォーカスが消える）。不正な値は、先に検査して通知し、入力欄だけを元に戻す（restoreSettingInputs）
  const edit = (d) => updateSettings(d, patch);
  try { edit(S.data); } catch (e) { toast(e.message); restoreSettingInputs(); return; } // 描き直すとフォーカスが消えるので、入力欄だけ元に戻す
  apply(edit, "設定を保存しました", { quiet: true });
  if (k.startsWith("label-")) el.value = groupLabels(S.data.settings)[k.slice("label-".length)]; // 空・前後の空白は、保存された値（空なら既定の呼び名）を出す。ほかの呼び名の注意は残す
  else el.closest("tr")?.querySelectorAll(".note.err").forEach((n) => n.remove()); // 直した項目の古い注意を消す（行の値をまるごと保存し直す項目だけ）
  refreshFoldBadge(el.closest("details[data-fold]"));
}

/** 不正な入力を、保存されている値（無ければ既定値）に戻す */
function restoreSettingInputs() {
  const v = settingsInputValues(S.data);
  const set = (name, value) => { const input = view.querySelector(`[data-set="${name}"]`); if (input) input.value = value; };
  set("waitingLongDays", v.waitingLongDays); // 呼び名は不正にならない（updateSettings が例外にするのは待ち長期化の日数だけ）
}

// 読み直しで待たせた描き直しは、入力が確定した（onChange のあと）・フォーカスが移り終わったあとに行う
// マウスを押している間はしない（押したボタンが描き直しで作り直されると、離したときのクリックが届かない）。離したあと（click の処理のあと）に行う
let pressing = false, pressTimer = null;
const flushSoon = () => setTimeout(() => { if (!pressing) sync.flush(); }, 0);
const release = () => { if (!pressing) return; pressing = false; clearTimeout(pressTimer); flushSoon(); };
document.addEventListener("pointerdown", () => { pressing = true; clearTimeout(pressTimer); pressTimer = setTimeout(release, 3000); }, true); // 離した知らせが来ないときも、待たせた描き直しを失わない
document.addEventListener("pointerup", release, true);
document.addEventListener("pointercancel", release, true);
view.addEventListener("change", flushSoon);
view.addEventListener("focusout", flushSoon);

function onChange(el) {
  const { date: today } = clock();
  if (el.dataset.fileinput !== undefined) {
    if (!el.files?.length) return;
    const files = [...el.files]; // 選び直しで el.files が変わる前に控える
    Promise.all(files.map((f) => f.text())).then((texts) => { try { const d = dataFromTexts(texts, files.map((f) => f.name)); S.chosenFiles = {}; texts.forEach((t, i) => { S.chosenFiles[Array.isArray(JSON.parse(t).projects) ? "shared" : "personal"] = { name: files[i].name, at: files[i].lastModified }; }); loaded(d); } catch (err) { S.openError = `開けません: ${err.message}`; } render(); });
    return;
  }
  if (el.dataset.tq !== undefined) { S.tq = el.value; render(); return; } // 検索欄は、Enter・フォーカスが外れたとき（change）に反映する（1 文字ごとに描き直すと、日本語入力の変換中の文字が消える）
  if (el.dataset.tstatus !== undefined) { S.tstatus = el.value; render(); return; }
  // 窓の開始日を変えたら、期限も同じ規則で動かす（開始が元の期限より後のとき、期間を保つ）。窓は #view の外なので、窓の中から欄を探す
  if (el.dataset.ap === "start") {
    const dueEl = el.closest("#addpop")?.querySelector('[data-ap="due"]'), old = el.dataset.prev ?? el.defaultValue;
    if (dueEl && isDate(old) && isDate(el.value) && isDate(dueEl.value)) dueEl.value = followEndDate(old, dueEl.value, el.value);
    el.dataset.prev = el.value;
    return;
  }
  if (el.dataset.bksel !== undefined) { if (el.checked) S.sel.add(el.dataset.bksel); else S.sel.delete(el.dataset.bksel); render(); return; } // 行頭のチェック。帯の出し入れのため描き直す
  if (el.dataset.bkv !== undefined) { S.bk[el.dataset.bkv] = el.value; return; } // 帯の入力は、描き直しで消さないよう下書きに残す
  // スケジュールの右の列
  if (el.dataset.tp !== undefined) { // 「今日へ」の入力欄の下書き（描き直しても入力を残す）。この欄を開いたままのときだけ
    const form = el.closest(".tdplan"), key = form?.querySelector("[data-tdplansave]")?.dataset.tdplansave;
    if (key && key === S.tdPlan?.key) S.tdPlan = tdPlanDraft(form, key);
    return;
  }
  if (el.dataset.ch !== undefined) { // 催促の入力欄も同じ。この欄を開いたままのときだけ
    const form = el.closest(".tdchaseform"), key = form?.querySelector("[data-chasesave]")?.dataset.chasesave;
    if (key && key === S.tdChase?.key) S.tdChase = tdChaseDraft(form, key, S.tdChase.mode);
    return;
  }
  if (el.dataset.mt) { // 会議の設定の欄のプロジェクト（自動の規則か、手で選ぶ）。選ぶと、その場で保存する。欄は開いたまま
    const id = el.dataset.mtid, v = el.value;
    apply((d) => updateMeeting(d, id, { projectId: v }), "会議を更新しました");
    return;
  }
  if (el.dataset.startup !== undefined) { S.startup = el.value; saveStartup(S.startup); return; } // 起動時の画面は、このブラウザだけの好み（ファイルには書かない）。描き直さない
  if (el.dataset.set !== undefined) { changeSetting(el); return; }
  if (el.dataset.hrowkind !== undefined) {
    const date = el.dataset.hrowkind, kind = el.value;
    apply((d) => addHoliday(d, { date, kind, note: (d.settings?.holidays ?? []).find((h) => h?.date === date)?.note }), "区分を変更しました");
    return;
  }
  if (el.dataset.rkw !== undefined) { const old = el.dataset.rkw; ruleApply((d) => renameProjectRule(d, old, el.value), "キーワードを変更しました", { inPlace: true }); return; }
  if (el.dataset.rpj !== undefined) { const kw = el.dataset.rpj, pid = el.value; ruleApply((d) => setProjectRule(d, kw, pid), "プロジェクトを変更しました", { inPlace: true }); return; }
  if (el.dataset.wlotherproj !== undefined || el.dataset.wlothertask !== undefined) { // 稼働の「ほかのタスク」: 選び直したら、日付・時刻の入力を残して、タスクの選択肢を描き直す（プロジェクトを変えたら、そのプロジェクトの先頭のタスク）
    const box = el.closest(".inl"), projectId = box.querySelector("[data-wlotherproj]").value;
    const taskId = el.dataset.wlotherproj !== undefined ? otherTasks(S.data, projectId)[0]?.id ?? "" : box.querySelector("[data-wlothertask]").value;
    const v = (k) => box.querySelector(`[data-wf="${k}"]`)?.value ?? "";
    S.wlEdit = { ...S.wlEdit, other: { projectId, taskId, date: v("date"), start: v("start"), end: v("end") } }; S.focusSel = `[data-${el.dataset.wlotherproj !== undefined ? "wlotherproj" : "wlothertask"}]`; render(); return;
  }
  if (el.dataset.projectpick !== undefined) { S.filter = el.value; S.resetScroll = true; render(); return; }
  if (el.dataset.kbproj !== undefined) { S.kbProj = el.value; render(); return; }
  if (el.dataset.pf) {
    const k = el.dataset.pf, pid = el.dataset.pid, p = S.data.projects.find((x) => x.id === pid);
    const closing = k === "status" && p && !isProjectClosed(p) && isProjectClosed({ status: el.value }); // 閉じた状態へ変えたときだけ、戻し方を知らせる（閉じたものどうし・戻すときは出さない）
    apply((d) => updateProject(d, pid, { [k]: el.value }), closing ? closedMsg(p.name, el.value) : "プロジェクトを更新しました", closing ? { ms: CLOSED_MS } : {});
    return;
  }
  if (el.dataset.mf) {
    const pid = el.dataset.pid, i = +el.dataset.i, ms = msKey(pid, i);
    apply((d) => updateMilestone(d, pid, i, { [el.dataset.mf]: el.value }, ms), "マイルストーンを更新しました");
    return;
  }
  if (el.dataset.ckdone !== undefined) {
    const [tid, iid] = el.dataset.ckdone.split("|"), done = el.checked;
    const before = S.data.tasks.find((t) => t.id === tid);
    const inForm = !!el.closest(".runpane,.rb"); // 作業中の欄（.runpane）と作業中の帯（.rb）のチェックだけは、Done のタスクでも押せる（updateChecklistItem の running）。apply で描き直したあとも、外れた古い要素の祖先で見分けられる
    if (!apply((d) => updateChecklistItem(d, tid, iid, { done }, { running: inForm }))) return;
    if (!done) { S.ckKept.delete(tid); return; } // 外したら、「続ける」の記録を消す（最後のチェックを入れ直すと、また確認する）
    // 最後のチェックを入れたら「Done にしますか？」。作業中の欄（.runpane）と作業中の帯（.rb）では出さない
    const c = clock();
    if (!inForm && lastCheckAsk(before, S.data.tasks.find((t) => t.id === tid), S.ckKept)) {
      const { future } = planDone(S.data, tid, "Done", c);
      S.pendingDone = { id: tid, status: "Done", stage: "last", n: future.length, future, open: [], checkAll: false };
      render();
    }
    return;
  }
  if (el.dataset.cktext !== undefined) {
    const [tid, iid] = el.dataset.cktext.split("|"), text = el.value;
    apply((d) => updateChecklistItem(d, tid, iid, { text })); // 空にすると例外のトーストが出て、描き直しで元に戻る
    return;
  }
  if (el.dataset.addpre !== undefined) {
    if (el.value.trim()) {
      const id = el.dataset.addpre, hit = predPick(S.data, id, el.value, el.dataset.predids !== "0");
      if (hit.length === 1) apply((d) => addPredecessor(d, id, hit[0], today), "前のタスクを追加しました");
      else { el.value = ""; toast(hit.length ? "同じ件名のタスクが複数あります。候補から選んでください" : "前のタスクの候補にありません。候補から選んでください"); }
    }
    return;
  }
  if (el.dataset.f) {
    const id = el.dataset.id, f = el.dataset.f;
    const t = S.data.tasks.find((x) => x.id === id);
    if (f === "status") { changeStatus(id, el.value); return; }
    if (f === "projectId") { apply((d) => moveToProject(d, id, el.value || null), "プロジェクトを付け替えました"); return; }
    if (f === "party") { apply((d) => updateTask(d, id, { waitingOn: { party: el.value, since: t.waitingOn?.since ?? today } }, today), "変更を保存しました"); return; }
    if (f === "repeat") {
      const r = el.value === "week" ? { unit: "week" } : el.value === "month" ? { unit: "month", day: Number(t.due.slice(8, 10)) } : null; // 毎月は、いまの期限の日にそろえる
      apply((d) => updateTask(d, id, { repeat: r }, today), "変更を保存しました");
      return;
    }
    if (f === "expected") { if (!t.waitingOn) return; apply((d) => updateTask(d, id, { waitingOn: { party: t.waitingOn.party, since: t.waitingOn.since, expected: el.value } }, today), "変更を保存しました"); return; }
    if (f === "group" || f === "subgroup") S.hlId = id; // 該当グループへ移った行を強調して見失わないようにする
    apply((d) => updateTask(d, id, { [f]: el.value }, today), "変更を保存しました", { rows: true });
  }
}

/* ---------- ドラッグ&ドロップ(枠・会議の配置と移動) ---------- */
let ghost = null, drag = null;
const minAtEl = (y, el) => { const g = calendarGeometry(), r = el.getBoundingClientRect(); return g.h0 + ((y - r.top) / r.height) * g.span; };
const findSession = (id) => allSessions(S.data).find((s) => s.id === id);
/** 枠が、完了したプロジェクトのタスクのものか（枠はタスクの projectId を持つ）。ドラッグ・つまみ・選択の安全網 */
const sessLocked = (id) => { const s = id ? findSession(id) : null; const t = s && S.data.tasks.find((x) => x.id === s.taskId); return !!t && !!editLockReason(S.data, t); };

/** ドロップ先の判定(データは変えない): { st, end, error?, warning, next, msg }。落とし先の読み取りだけここで行い、判断は dnd.js */
const planDrop = (dz, clientY) => planDropAt(S.data, drag, { date: dz.dataset.date, at: minAtEl(clientY, dz) }, clock());

/** ドラッグ中の時刻（10:00–11:00）を、ポインタの近くに出す。終わり・Esc・描き直しで消す */
function showTip(text, x, y) {
  let tip = document.getElementById("dragtip");
  if (!tip) { tip = document.createElement("div"); tip.id = "dragtip"; tip.setAttribute("aria-hidden", "true"); document.body.appendChild(tip); }
  tip.textContent = text;
  tip.style.left = `${x + 14}px`;
  tip.style.top = `${y + 14}px`;
}
function hideTip() { document.getElementById("dragtip")?.remove(); }

view.addEventListener("dragstart", (e) => {
  const ckm = e.target.closest("[data-ckmv]");
  if (ckm) { // チェックリストの項目の並べ替え（同じタスクの中だけ）
    drag = { kind: "ckorder", id: ckm.dataset.ckmv };
    e.dataTransfer.setDragImage(ckm.closest(".ck-row"), 12, 12);
    e.dataTransfer.setData("text/plain", drag.id);
    e.dataTransfer.effectAllowed = "move";
    return;
  }
  const pj = e.target.closest("[data-projmvh]");
  if (pj) { // プロジェクトの並べ替えの窓（完了も動かす）
    drag = { kind: "projorder", id: pj.dataset.projmvh };
    e.dataTransfer.setDragImage(pj.closest(".psort-r"), 12, 12);
    e.dataTransfer.setData("text/plain", drag.id);
    e.dataTransfer.effectAllowed = "move";
    return;
  }
  const ms = e.target.closest("[data-mvsec]");
  if (ms) { // 見出しの並び替え（大項目・中項目。同じプロジェクトの中だけ）。値は { pid, kind, group, subgroup }
    drag = { kind: "secorder", unit: JSON.parse(ms.dataset.mvsec) };
    e.dataTransfer.setDragImage(ms.closest("tr,.g-label"), 12, 12);
    e.dataTransfer.setData("text/plain", drag.unit.group);
    e.dataTransfer.effectAllowed = "move";
    return;
  }
  const kb = e.target.closest("[data-kbcard]");
  if (kb) { // かんばんのカード（落とした列の状態にする。dropToColumn）
    drag = { kind: "kb", id: kb.dataset.kbcard };
    e.dataTransfer.setData("text/plain", drag.id);
    e.dataTransfer.effectAllowed = "move";
    return;
  }
  const li = e.target.closest("[data-dragtask]"), bl = e.target.closest("[data-dragsess]"), mv = e.target.closest("[data-mvh]");
  if (bl && sessLocked(bl.dataset.dragsess)) { e.preventDefault(); return; } // 完了したプロジェクトのタスクの枠は動かさない（描画で draggable を付けないが、念のため）
  drag = li ? { kind: "task", id: li.dataset.dragtask } : bl ? { kind: "sess", id: bl.dataset.dragsess } : mv ? { kind: "order", id: mv.dataset.mvh } : null;
  if (!drag) return;
  if (mv) e.dataTransfer.setDragImage(mv.closest("tr,.g-label"), 12, 12); // 動かしているタスクの見た目にする（ガントは、横に長い行ではなくラベルだけ）
  e.dataTransfer.setData("text/plain", drag.id);
  e.dataTransfer.effectAllowed = "move";
});
/** タスク・見出しの並べ替え（リスト・ガントの「⠿」。drag.kind が "order" か "secorder"）。落とす位置の行を読み、判断は dnd.js。落とせない・動かないときは null */
function planOrder(e) {
  const row = e.target.closest?.("tr, .g-row");
  if (!row) return null;
  const info = (r) => { const s = r.matches("tr") ? r : r.querySelector(":scope > .g-label"); return s ? { id: s.dataset.mvrow, pid: s.dataset.mvgrp, g: s.dataset.mvg ?? "", sg: s.dataset.mvsg ?? "" } : {}; };
  const sibs = [...row.parentNode.children].filter((r) => r.matches("tr, .g-row"));
  const box = row.getBoundingClientRect();
  const rows = sibs.map(info), i = sibs.indexOf(row), upper = e.clientY < box.top + box.height / 2;
  if (drag.kind === "secorder") { // 線は、落とした行でなく、実際に入る境目の見出し行に出す
    const plan = planSectionOrderAt(S.data, drag.unit, rows, i, upper);
    if (!plan) return null;
    const m = sectionDropMark(rows, plan.unit ?? drag.unit, plan); return { ...plan, pos: m.pos, row: sibs[m.i] };
  }
  const plan = planOrderAt(S.data, drag.id, rows, i, upper);
  return plan && { ...plan, row };
}
/** チェックリストの項目の落とし先。落とす行を読み、判断は dnd.js。動かない・落とせないときは null */
function planCkOrder(e) {
  const row = e.target.closest?.(".ck-row");
  const box = row?.closest("[data-ckbox]");
  const [tid, iid] = drag.id.split("|");
  if (!row || box?.dataset.ckbox !== tid) return null;
  const rows = [...box.querySelectorAll(":scope > .ck-row")];
  const r = row.getBoundingClientRect();
  const plan = planCkOrderAt(S.data, tid, iid, rows.map((x) => x.dataset.ckid), rows.indexOf(row), e.clientY < r.top + r.height / 2);
  return plan && { tid, iid, ...plan, row };
}
/** プロジェクトの並べ替えの窓の落とし先。落とす行を読み、判断は dnd.js。動かない・落とせないときは null */
function planProjOrder(e) {
  const row = e.target.closest?.("[data-projrow]");
  if (!row) return null;
  const rows = [...row.parentNode.querySelectorAll(":scope > [data-projrow]")];
  const r = row.getBoundingClientRect();
  const plan = planProjOrderAt(S.data, drag.id, rows.map((x) => x.dataset.projrow), rows.indexOf(row), e.clientY < r.top + r.height / 2);
  return plan && { ...plan, row };
}
const clearOrderLine = () => view.querySelectorAll(".drop-before,.drop-after").forEach((r) => r.classList.remove("drop-before", "drop-after"));
view.addEventListener("dragover", (e) => {
  if (drag?.kind === "ckorder") {
    const p = planCkOrder(e);
    clearOrderLine();
    if (!p) return;
    e.preventDefault();
    p.row.classList.add(p.pos === "before" ? "drop-before" : "drop-after");
    return;
  }
  if (drag?.kind === "projorder") {
    const p = planProjOrder(e);
    clearOrderLine();
    if (!p) return;
    e.preventDefault();
    p.row.classList.add(p.pos === "before" ? "drop-before" : "drop-after");
    return;
  }
  if (drag?.kind === "order" || drag?.kind === "secorder") {
    const p = planOrder(e);
    clearOrderLine();
    if (!p) { hideTip(); return; }
    e.preventDefault();
    p.row.classList.add(p.pos === "before" ? "drop-before" : "drop-after");
    showTip(dropLabel(S.data, drag, p), e.clientX, e.clientY); // 落とすとどこへ入るかを、文字でも示す
    return;
  }
  if (drag?.kind === "kb") { if (e.target.closest("[data-kbcol]")) e.preventDefault(); return; }
  const dz = e.target.closest(".dz");
  if (!dz || !drag) return;
  e.preventDefault();
  const p = planDrop(dz, e.clientY), g = calendarGeometry();
  if (!ghost || !ghost.isConnected || ghost.parentNode !== dz) { ghost?.remove(); ghost = document.createElement("div"); ghost.className = "ghost"; dz.appendChild(ghost); }
  ghost.style.top = g.tp(p.st);
  ghost.style.height = g.ht(p.st, p.end);
  ghost.classList.toggle("ng", !!p.error);
  ghost.textContent = p.error ?? `${hm(p.st)}-${hm(p.end)}${p.warning ? `(${p.warning})` : ""}`;
  if (p.error) hideTip(); else showTip(`${hm(p.st)}–${hm(p.end)}`, e.clientX, e.clientY);
});
view.addEventListener("drop", (e) => {
  if (drag?.kind === "ckorder") {
    e.preventDefault();
    const p = planCkOrder(e);
    clearOrderLine();
    drag = null;
    if (p) apply((d) => moveChecklistItem(d, p.tid, p.iid, p.beforeId));
    return;
  }
  if (drag?.kind === "projorder") {
    e.preventDefault();
    const p = planProjOrder(e), id = drag.id;
    clearOrderLine();
    drag = null;
    if (p) apply((d) => moveProjectTo(d, id, { beforeId: p.beforeId }), "並べ替えました");
    return;
  }
  if (drag?.kind === "order") {
    e.preventDefault();
    const p = planOrder(e), id = drag.id;
    clearOrderLine();
    drag = null;
    if (p) apply((d) => moveTask(d, id, { beforeId: p.beforeId, group: p.group, subgroup: p.subgroup }), "並べ替えました");
    return;
  }
  if (drag?.kind === "secorder") {
    e.preventDefault();
    const p = planOrder(e), unit = p?.unit ?? drag.unit;
    clearOrderLine();
    drag = null;
    if (p) apply((d) => moveSection(d, unit.pid, unit, { beforeGroup: p.beforeGroup, beforeSubgroup: p.beforeSubgroup }), "並べ替えました");
    return;
  }
  if (drag?.kind === "kb") {
    const col = e.target.closest("[data-kbcol]"), id = drag.id;
    drag = null;
    if (col) { e.preventDefault(); dropToColumn(id, col.dataset.kbcol, e.clientX, e.clientY); }
    return;
  }
  const dz = e.target.closest(".dz");
  if (!dz || !drag) return;
  e.preventDefault();
  const p = planDrop(dz, e.clientY);
  drag = null;
  ghost?.remove(); ghost = null;
  hideTip();
  if (p.error) { toast(p.error); return; }
  apply((d) => p.next(d), `${p.msg}${p.warning ? `(${p.warning})` : ""}`);
});
view.addEventListener("dragend", () => { clearOrderLine(); drag = null; ghost?.remove(); ghost = null; hideTip(); noBlockClickUntil = Date.now() + 300; }); // ドラッグのあとの click では、枠の押下をしない

/* ---------- 枠の下端ドラッグ(終了時刻を変える) ---------- */
view.addEventListener("mousedown", (e) => {
  const h = e.target.closest("[data-rz]");
  if (!h || sessLocked(h.dataset.rz)) return; // 完了したプロジェクトのタスクの枠は、長さを変えない（描画でつまみを出さないが、念のため）
  e.preventDefault(); e.stopPropagation();
  const id = h.dataset.rz, blk = h.closest(".blk");
  blk.draggable = false; // つまみの操作中にブラウザ標準のドラッグが始まらないようにする
  const g = calendarGeometry();
  const rec = findSession(id);
  const a0 = Math.max(toMin(rec.start), g.h0);
  let end = null;
  const move = (ev) => {
    end = Math.min(LAST_END, Math.max(a0 + 15, Math.round(minAtEl(ev.clientY, blk.parentNode) / 15) * 15)); // 終了は 23:59 まで（24:00 は時刻に書けない）
    blk.style.height = g.ht(a0, end);
    showTip(`${hm(a0)}–${hm(end)}`, ev.clientX, ev.clientY);
  };
  const up = () => {
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
    hideTip();
    blk.draggable = true;
    noBlockClickUntil = Date.now() + 300; // つまみを離したあとの click では、枠の押下をしない
    if (end == null) return;
    const e2 = toHHMM(end);
    const at = clock();
    const r = resizeSession(S.data, id, e2, at);
    if (r.error) { toast(r.error); render(); } else apply(asEdit((d) => resizeSession(d, id, e2, at)), `終了を ${hm(end)} に変更しました${r.warning ? `(${r.warning})` : ""}`);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
});

/* ---------- 日表示の枠の中のボタン（.tlb）: 押しているあいだ、枠のドラッグを始めない ---------- */
view.addEventListener("mousedown", (e) => {
  if (blockPressKind((s) => e.target.closest(s)) !== "button") return;
  const blk = e.target.closest(".blk[draggable=true]");
  if (!blk) return;
  blk.draggable = false;
  document.addEventListener("mouseup", () => { blk.draggable = true; }, { once: true });
});

/* ---------- 前のタスクの強調(バーにマウスを置いたとき) ---------- */
view.addEventListener("mouseover", (e) => {
  const bar = e.target.closest("[data-gt]");
  const gb = bar?.closest(".gbody");
  if (gb) focusDeps(gb, bar.dataset.gt);
});
view.addEventListener("mouseout", (e) => {
  const gb = e.target.closest("[data-gt]")?.closest(".gbody");
  if (gb) focusDeps(gb, null);
});

/* ---------- ガント上のドラッグで日付を変更(1日単位) ---------- */
view.addEventListener("mousedown", (e) => {
  const tg = e.target.closest("[data-gt],[data-gp],[data-gms]");
  if (!tg || !tg.closest(".gscroll")) return;
  const handle = e.target.closest("[data-gh]")?.dataset.gh ?? "m";
  document.activeElement?.closest?.("[data-tpop]") && document.activeElement.blur(); // 窓で打ちかけの入力を、preventDefault で捨てない（blur で change を起こして保存する）
  const sc = tg.closest(".gscroll"), lane = tg.closest(".g-lane");
  const total = +sc.dataset.span, s0 = sc.dataset.s0, ppd = lane.offsetWidth / total;
  const idx = (d) => diffDays(d, s0);
  let kind, t, p, mIdx, mode = handle, s, en, raw;
  if (tg.dataset.gt) {
    kind = "t"; t = S.data.tasks.find((x) => x.id === tg.dataset.gt);
    raw = idx(taskStart(S.data, t.id));
    en = idx(t.due); s = Math.min(raw, en); // 開始が期限より後のタスクは、描画と同じく期限の 1 日分の棒として扱う
    if (tg.classList.contains("dot") || (!t.start && raw > en)) mode = "r"; // 点（期限だけのタスク）と、開始日の指定がなく前のタスクの期限が期限より後のタスクは、期限だけが動く（開始日を足し引きすると、期限より後になるため）
  } else if (tg.dataset.gp) {
    kind = "p"; p = S.data.projects.find((x) => x.id === tg.dataset.gp);
    s = idx(p.start); en = idx(p.due);
    if (mode === "m") return;
  } else {
    kind = "m"; const [pid, i] = tg.dataset.gms.split("|");
    p = S.data.projects.find((x) => x.id === pid); mIdx = +i; s = en = idx(p.milestones[mIdx].date); mode = "r";
  }
  // 完了したプロジェクト（描画はドラッグの入口を出さない。ここは安全網）: タスクのバーは動かさず、クリックで窓だけ開く。◆・全体バーは始めない
  const locked = kind === "t" && !!editLockReason(S.data, t);
  if (kind !== "t" && lockReasonOfProject(p)) return;
  e.preventDefault();
  const gbody = tg.closest(".gbody");
  gbody?.classList.add("dep-hide"); // ドラッグ中は線がずれるので隠す(離したら戻す)
  const x0 = e.clientX;
  let dd = 0;
  const pct = (n) => `${((n / total) * 100).toFixed(3)}%`;
  // 右つまみ: 開始日の指定がなく、開始 ≥ 期限のタスク（点・前のタスクだけが頼りの帯）は、前のタスクの期限へ跳ばさず、そのまま動かす。それ以外は開始日より前へ動かさない
  const edges = (dd) => {
    if (mode === "l") {
      if (kind === "t" && raw <= en && s + dd > en) return [s + dd, s + dd + (en - s)]; // タスクの開始は期限を超えて動かせる。期限は、元の期間を保って一緒に動く（moveTaskDates の followEndDate と同じ）
      return [Math.min(s + dd, en), en];
    }
    if (mode === "r") {
      const free = kind === "m" || (kind === "t" && !t.start && s >= en);
      const ne = free ? en + dd : Math.max(en + dd, s);
      return [kind === "t" && free ? Math.min(raw, ne) : s, ne]; // 開始日の指定がないタスクは、保存後、前のタスクの期限（raw）から期限までの棒になる（期限が raw より前なら、期限の 1 日分）。プレビューも同じにする
    }
    return [s + dd, en + dd];
  };
  const move = (ev) => {
    if (locked) return;
    dd = Math.round((ev.clientX - x0) / ppd);
    const [ns, ne] = edges(dd);
    const dot = tg.classList.contains("dot");
    if (kind === "m" || dot) tg.style.left = dot ? `calc(${pct(ne)} + ${pct(0.5)})` : pct(ne); // 点は日付マスの中央（描画と同じ）
    else { tg.style.left = pct(ns); tg.style.width = pct(ne - ns + 1); } // 期限日のマスを含める（描画と同じ）
    tg.title = `${fmtMD(addDays(s0, ns))}〜${fmtMD(addDays(s0, ne))}`;
  };
  const up = (ev) => {
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
    gbody?.classList.remove("dep-hide");
    if (!dd) { if (kind === "t") openTaskPop(t.id, ev.clientX, ev.clientY); return; } // 動かさずに離した = クリック
    const [ns, ne] = edges(dd);
    let result, msg, dragEdit;
    if (kind === "t") {
      const m = mode === "l" ? "start" : mode === "r" ? "due" : "both";
      const amt = m === "start" ? ns - s : m === "due" ? ne - en : dd;
      result = moveTaskDates(S.data, t.id, m, amt);
      dragEdit = (d) => { const r = moveTaskDates(d, t.id, m, amt); if (r.error) throw new Error(r.error); return r.data; };
      msg = `${t.id}: ${fmtMD(addDays(s0, ns))}〜${fmtMD(addDays(s0, ne))}`;
    } else if (kind === "p") {
      const edge = mode === "l" ? "start" : "due", amt = mode === "l" ? ns - s : ne - en, pid = p.id;
      result = moveProjectDates(S.data, pid, edge, amt);
      dragEdit = asEdit((d) => moveProjectDates(d, pid, edge, amt));
      msg = `${p.name}: ${fmtMD(mode === "l" ? addDays(s0, ns) : p.start)}〜${fmtMD(mode === "r" ? addDays(s0, ne) : p.due)}`;
    } else {
      const pid = p.id;
      const ms = msKey(pid, mIdx);
      try { result = { data: moveMilestone(S.data, pid, mIdx, dd, ms) }; } catch (err) { result = { error: err.message }; } // moveMilestone は拒否を投げる（apply の外で試すため）
      dragEdit = (d) => moveMilestone(d, pid, mIdx, dd, ms);
      msg = `マイルストーン「${p.milestones[mIdx].name}」を ${fmtMD(addDays(s0, ne))} に変更しました`;
    }
    if (result.error) { toast(result.error); render(); return; }
    apply(dragEdit, msg);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
});

/* ---------- キーボード ---------- */
// 週表示の日付の見出し: Shift+Enter で、その日の日表示（Enter は、ほかのボタンと同じく click になり、その日を選ぶ）
view.addEventListener("keydown", (e) => {
  const dh = e.key === "Enter" && e.shiftKey && !imeActive(e) ? e.target.closest?.("[data-day]") : null;
  if (!dh) return;
  e.preventDefault();
  S.sview = "day"; moveSdate(dh.dataset.day);
});
document.addEventListener("keydown", (e) => {
  if ($("addpop")?.open) return; // 窓が開いている間の Esc は、窓の cancel が受ける（下の画面の窓・入力欄は閉じない）
  if ($("memopop")?.open) return; // メモの窓も同じ
  if ($("critpop")?.open) return; // クリティカルパスの窓も同じ
  if ($("helppop")?.open) return; // 「使い方」の窓も同じ
  if (e.key === "Escape" && $("addmenu")?.classList.contains("open")) { closeAddMenu(); return; } // 「＋ 追加」のメニューだけを閉じる
  if (e.key === "Escape" && S.fileInfo) { closeFileInfo(); return; } // 札の詳細だけを閉じる（開いている入力欄の下書きは、次の Escape まで残す）
  if (e.key === "Escape" && S.tpop) { closeTaskPop(); render(); return; }
  if (e.key === "Escape" && S.projSort) { S.projSort = false; render(); return; }
  if (e.key === "Escape" && imeActive(e)) return; // 日本語入力の変換中の Esc は、変換の取り消し（欄・浮かぶカードを閉じない）
  // 右の列の欄・確認は、開いている 1 つを閉じる（確認なら確認だけ）
  if (e.key === "Escape" && S.screen === "schedule" && S.askSwitch) { S.askSwitch = null; render(); return; }
  if (e.key === "Escape" && S.screen === "schedule" && (S.pendingWait || S.pendingDone) && view.querySelector(".rb-card")) { closeRbCard(); render(); return; }
  if (e.key === "Escape" && S.screen === "schedule" && anyPane()) { closePanes(); render(); return; }
});
/** Enter で確定する欄（data-enter="名前"）の確定処理。Escape で取り消すのは、データを持つ欄ごと（ガントの追加欄は下、ほかの入力欄は document の Escape） */
const ENTER = {
  gadd: (el) => submitGAdd(el),
  msadd: (el) => submitMsAdd(el),
  aptask: () => submitTaskAdd({ keepOpen: false }),
  approject: () => submitProjectAdd(),
  rule: () => addRule(),
  holiday: () => addHolidayFromInput(),
  extraday: () => addWorkdayFromInput(),
  wait: (el) => submitWait(el.dataset.waitparty ?? el.dataset.waitexp),
  ckadd: (el) => submitCkAdd(el),
  bkdays: () => bulkRun("shift"),
  bkdate: () => bulkRun("date"),
};
/** Enter で確定する欄（data-enter）なら、確定して true（変換中の Enter は、確定しない）。view と #addpop で共有 */
function enterConfirm(e) {
  const en = e.target.closest?.("[data-enter]");
  if (!en || e.key !== "Enter" || imeActive(e)) return false;
  e.preventDefault(); ENTER[en.dataset.enter]?.(en);
  return true;
}
addpop.addEventListener("keydown", (e) => { enterConfirm(e); });
view.addEventListener("keydown", (e) => {
  if (enterConfirm(e)) return;
  if (e.key === "Escape" && e.target.matches("[data-gadd]")) { S.addAt = null; render(); return; }
  if (e.key === "Escape" && e.target.matches("[data-msadd-name],[data-msadd-date]")) { S.msAdd = null; render(); return; }
});

/* ---------- Claude Code への依頼（画面下の帯） ---------- */
const nowIso = () => new Date().toISOString();

/** 打ちかけの入力（依頼・対象・返信・理由・原因）を S.ib に取り込む。描き直しで消さないため */
function captureBar() {
  const el = $("claudebar");
  const t = el.querySelector("[data-ib-text]");
  if (t) S.ib.text = t.value;
  const p = el.querySelector("[data-ib-project]");
  if (p) S.ib.projectId = p.value;
  for (const [attr, key] of [["data-ib-reply", "replies"], ["data-ib-reason", "reasons"], ["data-ib-cause", "causes"]]) {
    for (const x of el.querySelectorAll(`[${attr}]`)) S.ib[key][x.getAttribute(attr)] = x.value;
  }
  for (const x of el.querySelectorAll("[data-ib-pick]:checked")) S.ib.picks[x.dataset.ibPick] = +x.value;
}

/** 描き直しのあとに、フォーカスを戻す入力欄の特定（data-ib-text など。依頼ごとの欄は ID つき） */
function barSelector(a) {
  const d = a.dataset;
  if (d.ibText !== undefined) return "[data-ib-text]";
  if (d.ibProject !== undefined) return "[data-ib-project]";
  for (const k of ["ibReply", "ibReason", "ibCause"]) if (d[k] !== undefined) return `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${CSS.escape(d[k])}"]`;
  return null;
}

let barSig = "", composing = false, barDirty = false;
/** 帯を描く。中身（依頼・見ている印・開閉）が変わっていなければ描き直さない（入力中の文字・変換・スクロールを壊さない）。force は、入力欄を空にしたときなど */
function renderBar(force = false) {
  const el = $("claudebar");
  if (!S.data) { el.innerHTML = ""; barSig = ""; return; }
  if (composing) { barDirty = true; return; } // 日本語入力の変換中は、終わるまで待つ
  if (!force && barSignature() === barSig) return;
  captureBar();
  const a = document.activeElement;
  const keep = a && el.contains(a) ? { sel: barSelector(a), s: a.selectionStart, e: a.selectionEnd } : null;
  el.innerHTML = renderInboxBar(S.data, { ...S.ib, canWrite: store.hasFile, nowMs: Date.now() });
  barSig = barSignature();
  if (keep?.sel) {
    const n = el.querySelector(keep.sel);
    if (n) { n.focus(); try { n.setSelectionRange(keep.s, keep.e); } catch { /* 選択できない欄 */ } }
  }
}
const barSignature = () => JSON.stringify([S.data?.inbox?.requests, S.data?.projects, isWatching(S.data ?? {}, Date.now()), S.ib.open, store.hasFile]);

function sendRequest() {
  captureBar();
  const text = S.ib.text.trim();
  if (!text) { badField($("claudebar").querySelector("[data-ib-text]"), "依頼が空です"); return; }
  const projectId = S.ib.projectId || null, now = nowIso();
  if (apply((d) => submitRequest(d, { text, projectId, now }), "依頼を送りました。Claude Code が受け取ると、状態が変わります")) {
    $("claudebar").querySelector("[data-ib-text]").value = ""; //描き直しは、画面の入力欄の値を先に取り込むので、画面側も空にする
    S.ib.text = "";
    saveInboxDraft("");
    renderBar(true);
  }
}

function replyRequest(id) {
  captureBar();
  const text = (S.ib.replies[id] ?? "").trim();
  if (!text) { badField($("claudebar").querySelector(`[data-ib-reply="${CSS.escape(id)}"]`), "返信が空です"); return; }
  const now = nowIso();
  if (apply((d) => replyToRequest(d, id, text, now), "返信しました")) { delete S.ib.replies[id]; renderBar(); }
}

/** 提案の承認。HTML 自身が、その場で適用して保存する。先に Claude Code が適用・却下していたら、何もしない。提案のあとにデータが変わっていたら、失敗にする */
function approveRequest(id) {
  captureBar();
  const req = getRequest(S.data, id);
  if (!req || req.status !== "proposed") { toast("この依頼は、すでに処理されています"); sync.pollInbox(true); return; }
  const reason = String(S.ib.reasons[id] ?? req.proposal.reason ?? "").trim();
  const cause = S.ib.causes[id] ?? req.proposal.cause ?? "その他";
  if (!reason) { badField($("claudebar").querySelector(`[data-ib-reason="${CSS.escape(id)}"]`), "変更履歴に残す理由が空です"); return; }
  const today = clock().date, now = nowIso();
  const choice = S.ib.picks[id] ?? 0; // プロジェクトの候補の番号（候補の無い提案では使わない）
  const ok = apply((d) => approveEdit(d, id, { reason, cause, today, now, choice }), null);
  if (!ok) return;
  const after = getRequest(S.data, id)?.status;
  toast(after === "applied" ? "反映しました" : "提案のあとにデータが変わったので、反映しませんでした。「もう一度提案してもらう」を押してください");
}

// 15 分刻み（:00・:15・:30・:45）の自動更新。赤い線・経過時間・未確認・「いま」・「開始の時間です」の帯を、時刻に合わせる
const fixedClock = !!params.get("today"); // ?today= の固定の時計では、予約しない（テスト・デモの画面を動かさない）
/** 描き直すと失う・邪魔になる状態か。入力の打ちかけ、開いたカード・確認（切り替えの確認の文面は時刻を含む）、ドラッグ、押している最中 */
function busy() {
  return isEditing() || hasDraftCheck() || anyPane() || !!S.tpop || confirmOpen({ pendingWait: S.pendingWait, pendingDone: S.pendingDone, onScreen: !!view.querySelector(CONFIRM_PROMPT_SEL) }) || !!S.askSwitch || !!drag || pressing;
}
/** 赤い線だけを、今の時刻へ動かす（描き直さない） */
function moveNowLine() {
  const top = calendarGeometry().tp(toMin(clock().time));
  view.querySelectorAll(".nowline").forEach((el) => { el.style.top = top; });
}
function tick() {
  const act = tickAction({ screen: S.screen, busy: busy(), fixed: fixedClock });
  if (act === "none") return;
  moveNowLine();
  if (act === "redraw") { S.tickPending = false; render(); } else S.tickPending = true; // 入力などの最中は線だけ動かし、残りは 15 秒ごとの再試行で、閉じたあとに描く
}
function scheduleTick() { setTimeout(() => runThenRearm(tick, scheduleTick), msToNextQuarter()); }
if (!fixedClock) scheduleTick();
setInterval(() => { if (S.tickPending && !busy()) { S.tickPending = false; render(); } }, 15000);

// Claude Code の更新（受け取り・提案・見ている印）を読み直す。帯が開いている、または処理中の依頼があるときは 4 秒ごと、そうでなければ 16 秒ごと
setInterval(() => sync.pollInbox(), 4000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync.pollInbox(true); });

$("claudebar").addEventListener("click", (e) => {
  const q = (sel) => e.target.closest(sel);
  if (q("[data-ib-toggle]")) { captureBar(); S.ib.open = !S.ib.open; if (S.ib.open && !S.ib.projectTouched && !S.ib.projectId && S.filter !== "all" && S.filter !== "none" && openProjects(S.data).some((p) => p.id === S.filter)) S.ib.projectId = S.filter; renderBar(); if (S.ib.open) sync.pollInbox(true); return; }
  const ex = q("[data-ib-example]");
  if (ex) {
    captureBar();
    const t = ibExamples(S.data, S.ib.projectId || (S.filter !== "all" && S.filter !== "none" ? S.filter : ""), clock().date)[ex.dataset.ibExample] ?? "";
    S.ib.text = S.ib.text.trim() ? `${S.ib.text.replace(/\s+$/, "")}\n${t}` : t;
    saveInboxDraft(S.ib.text);
    $("claudebar").querySelector("[data-ib-text]").value = S.ib.text; // 描き直しは画面の入力欄の値を先に取り込むので、画面側にも入れる
    renderBar(true);
    $("claudebar").querySelector("[data-ib-text]").focus();
    return;
  }
  if (q("[data-ib-send]")) { sendRequest(); return; }
  const ap = q("[data-ib-approve]"); if (ap) { approveRequest(ap.dataset.ibApprove); return; }
  const rj = q("[data-ib-reject]"); if (rj) { const id = rj.dataset.ibReject, now = nowIso(); apply((d) => rejectRequest(d, id, now), "却下しました"); return; }
  const rs = q("[data-ib-replysend]"); if (rs) { replyRequest(rs.dataset.ibReplysend); return; }
  const rt = q("[data-ib-retry]"); if (rt) { const id = rt.dataset.ibRetry, now = nowIso(); apply((d) => retryRequest(d, id, now), "もう一度提案を頼みました"); }
});
$("claudebar").addEventListener("compositionstart", () => { composing = true; });
$("claudebar").addEventListener("compositionend", () => { composing = false; if (barDirty) { barDirty = false; renderBar(); } });
$("claudebar").addEventListener("input", (e) => {
  if (e.target.matches("[data-ib-text]")) { S.ib.text = e.target.value; saveInboxDraft(S.ib.text); }
});
$("claudebar").addEventListener("change", (e) => {
  if (e.target.matches("[data-ib-project]")) S.ib.projectTouched = true; // 利用者が選び直したら、画面の絞り込みで上書きしない
  if (e.target.matches("[data-ib-project],[data-ib-cause],[data-ib-reason],[data-ib-reply],[data-ib-pick]")) captureBar();
});
$("claudebar").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || imeActive(e)) return;
  if (e.target.matches("[data-ib-reply]")) { e.preventDefault(); replyRequest(e.target.dataset.ibReply); }
  else if (e.target.matches("[data-ib-text]") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendRequest(); }
});

let depsQueued = false;
window.addEventListener("resize", () => {
  syncSticky();
  if (!depsQueued) { depsQueued = true; requestAnimationFrame(() => { depsQueued = false; drawAllDeps(); }); } // ウィンドウを引っ張る間、線は 1 フレームに 1 回だけ引き直す
  placeFileInfo();
  placeTlCard();
  queueBelow();
});
window.addEventListener("scroll", queueBelow, { passive: true });
view.addEventListener("scroll", (e) => { if (e.target.classList?.contains("tl-scroll")) placeTlCard(); }, true); // 時間軸の横スクロールで、浮かぶカードを枠に付いて動かす（ページの縦スクロールは、同じ .cal の中の層なので計算し直さなくてよい）

installTimeFields(document);
render();
startup();
