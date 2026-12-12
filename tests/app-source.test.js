import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const src = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
// トップレベルの関数 name の全文（行頭の `function name` から、行頭の `}` まで）。固定の文字数で切ると、関数が伸びたときに、検査の対象が黙って欠ける
const fnSource = (name) => {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`関数 ${name} が見つかりません`);
  const m = /\r?\n\}/.exec(src.slice(i)); // 改行が CRLF でも LF でも、行頭の } まで
  if (!m) throw new Error(`関数 ${name} の終わりが見つかりません`);
  return src.slice(i, i + m.index + m[0].length);
};
test("fnSource: focusSelector を、固定の文字数でなく、関数の終わりまで切り出す（検査の対象が、関数が伸びても欠けない）", () => {
  const f = fnSource("focusSelector");
  assert.ok(f.startsWith("function focusSelector(") && f.endsWith("}"), "関数の全文（行頭の } まで）");
  assert.ok(f.includes("return null;"), "末尾の return null まで含む");
  assert.ok(f.length > 1500, "固定の長さの切り出しなら欠ける長さの全文を返す: " + f.length);
  assert.ok(!f.includes("function render("), "次の関数まで食い込まない");
});

test("ヘッダーの札の詳細: placeFileInfo が、押した札の真下（左端をそろえ、画面の内側に収める）に置き、幅も決める。描画のあとと resize で呼ぶ", () => {
  const f = src.slice(src.indexOf("function placeFileInfo("), src.indexOf("/** 札の詳細を隠す")); // 次の関数の直前の説明コメントまで
  assert.match(f, /Math\.min\(c\.left, vw - 16 - w\)/, "札の左端に合わせ、右へはみ出さない");
  assert.match(f, /Math\.max\(16,/, "左へはみ出さない");
  assert.match(f, /c\.bottom - b\.top/, "札の真下（折り返した 2 行目の札でも）");
  assert.match(f, /Math\.min\(360, vw - 32\)/, "幅の狭い画面では幅を縮める");
  assert.ok(/placeFileInfo\(\);\s*renderBar\(\);/.test(src), "描画のあとに呼ぶ");
  const rz = src.slice(src.indexOf("addEventListener(\"resize\""));
  assert.ok(rz.slice(0, 500).includes("placeFileInfo();"), "resize で呼ぶ");
});

const stk = readFileSync(new URL("../plugins/project-lens/src/ui/sticky.js", import.meta.url), "utf8"); // 固定表示（日付軸・列見出しの複製、横スクロールのそろえ）

// 編集は、いまのデータへの差分として書く。決まった結果を返す編集（() => data）は、保存の競合のとき、最新のファイルに当て直すと、
// 他（Claude Code など）の更新を消してしまう。
test("app.js: apply の編集は、必ず引数のデータを受け取る（決まった結果を返す編集を持たない）", () => {
  assert.doesNotMatch(src, /apply\(\(\) =>/);
  assert.doesNotMatch(src, /applyFixed/);
  assert.doesNotMatch(src, /next: \(\) =>/);
});

test("app.js: 状態の変更は changeStatus に集める（リストの select・編集欄）。今日のタスクに着手・完了のボタンは無い", () => {
  assert.match(src, /function changeStatus\(/);
  const onChangeStatus = src.slice(src.indexOf('if (f === "status")'), src.indexOf('if (f === "party")'));
  assert.match(onChangeStatus, /changeStatus\(/);
  assert.ok(!src.includes("data-setstatus"), "今日のタスクの着手・完了のボタンは無い");
  assert.match(src, /const scheduleOpts = \(\) => \(\{[^\n]*pendingDone: S\.pendingDone/);
});

// リストでは select が確認の行の横に残るので、選び直したときに前の確認（Done の警告・待ち先の入力）が残ると、古い選択で Done・Waiting にできてしまう
test("app.js: changeStatus は、最初に pendingDone と pendingWait を外す（要るときだけ立て直す）", () => {
  const body = src.slice(src.indexOf("function changeStatus("), src.indexOf("function setStatus("));
  const first = body.split(/\r?\n/)[1].trim();
  assert.match(first, /^S\.pendingDone = null; S\.pendingWait = null;/);
});

test("app.js・index.html: 開始画面の案内、帯の対象の引き継ぎ、#toast の role", () => {
  assert.ok(!src.includes("data/sample.json"));
  assert.ok(src.includes("/project-lens:init") && src.includes(".project-lens/data.json"));
  assert.doesNotMatch(src, /pendingReplan|dueChange|replanAction/, "期限を変えたときの確認パネルは持たない（前後の確認は Claude Code に頼む）");
  const toggle = src.slice(src.indexOf('q("[data-ib-toggle]")'));
  assert.match(toggle.slice(0, 400), /!S\.ib\.projectId && S\.filter !== "all"[^\n]*S\.ib\.projectId = S\.filter/);
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.match(html, /<div id="toast"[^>]*role="status"/);
});

test("app.js: 設定タブの data-set は updateSettings で保存し、data-rmove は moveProjectRule、focusSelector も data-set を扱う", () => {
  assert.match(src, /updateSettings\(/);
  assert.match(src, /moveProjectRule\(/);
  assert.match(src, /data-rmove/);
  const fs = fnSource("focusSelector");
  assert.match(fs, /d\.set/);
});

test("app.js: 休みの追加（期間を含む）・区分の変更・削除と、営業日の指定の追加・削除は edit.js の関数を通る。期間は除外した日数を通知し、Enter でも追加する。focusSelector も新しい入力を扱う", () => {
  for (const f of ["addHoliday(", "addHolidayRange(", "holidayRangeDays(", "removeHoliday(", "addWorkday(", "removeWorkday("]) assert.ok(src.includes(f), f);
  for (const a of ["[data-hadd]", "[data-hdel]", "dataset.hrowkind", "[data-wadd]", "[data-wdel]"]) assert.ok(src.includes(a), a);
  assert.ok(src.includes("holiday: () => addHolidayFromInput()"), "Enter は data-enter=holiday で追加する");
  assert.ok(src.includes("extraday: () => addWorkdayFromInput()"), "Enter は data-enter=extraday で追加する");
  assert.match(src, /除外/);
  assert.match(src, /日本の祝日は未取得/);
  const fs = fnSource("focusSelector");
  for (const k of ["hnew", "hto", "hnote", "wnew", "wnote"]) assert.ok(fs.includes(`"${k}"`), k);
});

test("schedule.js: カレンダー上部の確認（doneAsk）は無い（今日のタスクのパネルに移した）", () => {
  const sc = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  assert.doesNotMatch(sc, /doneAsk/);
  assert.doesNotMatch(sc, /statusButtons/);
});

test("app.js: 枠のドラッグ・下端ドラッグの間、ポインタの近くに時刻（開始–終了）を出し、終わり・描き直しで消す", () => {
  assert.match(src, /function showTip\(/);
  assert.match(src, /function hideTip\(/);
  const over = src.slice(src.indexOf('view.addEventListener("dragover"'), src.indexOf('view.addEventListener("drop"'));
  assert.match(over, /showTip\(/, "dragover で更新");
  const end = src.slice(src.indexOf('view.addEventListener("drop"'), src.indexOf("/* ---------- 枠の下端ドラッグ"));
  assert.match(end, /hideTip\(\)[\s\S]*dragend|dragend[\s\S]*hideTip\(\)/);
  assert.equal((end.match(/hideTip\(\)/g) ?? []).length >= 2, true, "drop と dragend の両方");
  const rz = src.slice(src.indexOf("/* ---------- 枠の下端ドラッグ"), src.indexOf("/* ---------- ガント上のドラッグ"));
  assert.match(rz, /const move = [\s\S]*showTip\(/, "長さ変更中の更新");
  assert.match(rz, /const up = [\s\S]*hideTip\(\)/, "離したら消す");
  assert.match(src, /function render\(\) \{[^\n]*\n\s*hideTip\(\)/, "描き直しで消す");
});

test("app.js: 画面（タブ）を切り替えるとき、未来の予定枠の確認待ち（pendingDone）を捨てる（出す場所が無い画面で残らない）", () => {
  const tab = src.slice(src.indexOf("S.screen = b.id.slice(4);"), src.indexOf("S.screen = b.id.slice(4);") + 200);
  assert.match(tab, /S\.pendingDone = null/);
});

test("app.js: 表示の好み（togglePref）を反転するとき、確認待ち（pendingDone）を捨てる。ガント実績は廃止した", () => {
  const pf = src.slice(src.indexOf("function togglePref"), src.indexOf("function togglePref") + 400);
  assert.match(pf, /S\.pendingDone = null/);
  assert.doesNotMatch(src, /data-pref="actual"|showActual/, "ガント実績は廃止した");
});

test("app.js: 「参加しない会議」のボタン（data-sskip）は showSkipped を反転し、scheduleOpts に渡す。data-pref は持たない（右の列の取っ手と干渉しない）", () => {
  assert.match(src, /q\("\[data-sskip\]"\)\) \{ togglePref\("showSkipped"\)/);
  assert.match(src, /const scheduleOpts = \(\) => \(\{[^\n]*showSkipped: S\.prefs\.showSkipped/);
  const sc = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  assert.doesNotMatch(sc, /data-sskip[^>]*data-pref|data-pref[^>]*data-sskip/);
});

test("schedule.js: ブロックの時刻は esc して出す（toMin が先に検証するが、描画側でも守る）", () => {
  const sc = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  assert.match(sc, /\$\{esc\(m\.start\)\}-\$\{esc\(m\.end\)\}/);
  assert.match(sc, /\$\{esc\(t\.start\)\}-\$\{esc\(t\.end\)\}/); // 作業枠の時刻（t は枠自身か、実績のブロックの actual）
});

test("app.js: 営業日の指定の追加は、入力欄の値を先に取り出してから edit に入れる（保存の競合で当て直されても日付が空にならない）。終了日を入れたら同じ日でも期間として扱う", () => {
  const fn = src.slice(src.indexOf("function addWorkdayFromInput"), src.indexOf("function addWorkdayFromInput") + 600);
  assert.match(fn, /const date = view\.querySelector\("\[data-wnew\]"\)/);
  assert.match(fn, /const edit = \(d\) => addWorkday\(d, \{ date, note \}\)/);
  assert.match(src, /const range = to !== "";/);
});

test("app.js: 「解除して完了にする」を押したとき、確認を出した時点の枠のうち、いまもまだ開始していないものだけを解除する（確認から確定の間に始まった枠を消さない）", () => {
  const i = src.indexOf('const dk = q("[data-doneok]")');
  const ok = src.slice(i, i + 400);
  assert.match(ok, /pd\.future\.filter\(\(sid\) => futurePlanned\(S\.data, pd\.id, clock\(\)\)\.includes\(sid\)\)/);
});

test("app.js: 設定タブの入力の保存は、成功しても描き直さない（時刻は時・分を打つたびに change が起き、描き直すと入力の位置が「時」に戻って、続きが打てなくなる）。直した項目の古い注意だけ消す", () => {
  const fn = src.slice(src.indexOf("function changeSetting"), src.indexOf("function changeSetting") + 2000);
  assert.ok(fn.includes('apply(edit, "設定を保存しました", { quiet: true })'));
  assert.match(fn, /\.note\.err/);
});

test("app.js: 勤務時間（workday）の入力・保存待ちのタイマーを持たない", () => {
  for (const x of ["workday", "changeSettingSoon", "settingTimer", "DEFAULT_WORKDAY", "wdOf"]) assert.ok(!src.includes(x), x);
});

test("app.js: 設定タブの入力の保存後、古い注意を消すのは待ち長期化の日数だけ（呼び名は片方だけ直しても、もう片方の注意を残す）。呼び名は保存された値（空なら既定）を入力欄に出す", () => {
  const fn = src.slice(src.indexOf("function changeSetting(el)"), src.indexOf("function changeSetting(el)") + 1500);
  assert.match(fn, /k\.startsWith\("label-"\)/);
  assert.match(fn, /groupLabels\(S\.data\.settings\)/);
});

test("app.js: 設定タブの入力が不正なときは、描き直さず、入力欄を保存された値に戻す（描き直すとフォーカスが消える）", () => {
  const fn = src.slice(src.indexOf("function changeSetting(el)"), src.indexOf("function changeSetting(el)") + 2000);
  assert.match(fn, /try \{ edit\(S\.data\); \} catch \(e\) \{ toast\(e\.message\); restoreSettingInputs\(\); return; \}/);
  assert.match(src, /function restoreSettingInputs\(\)/);
  assert.match(src, /settingsInputValues\(S\.data\)/);
});

test("app.js: 状態を Done にしたとき、進行中の枠を残したことを知らせる", () => {
  const fn = fnSource("setStatus");
  assert.match(fn, /runningPlanned\(S\.data, id, clock\(\)\)/);
  assert.ok(fn.includes("進行中の枠") && fn.includes("実績を入れます") && !fn.includes("実績にする"));
});

test("app.js: 帯の対象は、利用者が選び直したあとは、画面の絞り込みで上書きしない（「すべて」を選んだのに戻される）", () => {
  assert.match(src, /e\.target\.matches\("\[data-ib-project\]"\)\) S\.ib\.projectTouched = true/);
  assert.ok(src.includes('!S.ib.projectTouched && !S.ib.projectId && S.filter !== "all"'));
});

test("app.js: 帯を開いたとき、選択中のプロジェクトが完了なら、対象に自動で入れない", () => {
  const toggle = src.slice(src.indexOf('q("[data-ib-toggle]")')).split("\n")[0];
  assert.match(toggle, /openProjects\(S\.data\)\.some\(\(p\) => p\.id === S\.filter\)[^\n]*S\.ib\.projectId = S\.filter/);
});

test("app.js: 設定タブの保存の編集は updateSettings(d, patch)。不正な入力の復元は、不正になりうる待ち長期化の日数だけ（呼び名は不正にならない）", () => {
  const fn = src.slice(src.indexOf("function changeSetting(el)"), src.indexOf("function changeSetting(el)") + 2000);
  assert.ok(fn.includes("const edit = (d) => updateSettings(d, patch);"));
  const rs = src.slice(src.indexOf("function restoreSettingInputs()"), src.indexOf("function restoreSettingInputs()") + 600);
  assert.ok(rs.includes('set("waitingLongDays"') && !rs.includes("workday"));
  assert.ok(!rs.includes("label-"));
});

test("app.js: 「土日祝を営業日に数える」のスイッチは、チェックの状態で保存し、描き直す（祝日・休みの節の説明を切り替えるため。quiet にしない）", () => {
  const fn = src.slice(src.indexOf("function changeSetting(el)"), src.indexOf("function changeSetting(el)") + 700);
  assert.match(fn, /k === "countWeekendsAndHolidays"/);
  assert.match(fn, /updateSettings\(d, \{ countWeekendsAndHolidays: el\.checked \}\)/);
  const line = fn.split("\n").find((l) => l.includes("countWeekendsAndHolidays: el.checked"));
  assert.doesNotMatch(line, /quiet/);
});

test("app.js: 休みの期間登録の通知は、土日祝を営業日に数える設定のとき、「日本の祝日は未取得のため、土日だけを除きました」を付けない（何も除いていない）", () => {
  const i = src.indexOf("holidayRangeDays(S.data, from, to)");
  assert.ok(i > 0);
  assert.match(src.slice(i, i + 700), /countWeekendsAndHolidays/);
});

test("app.js: ガントのドラッグ中のバーの幅は、期限日のマスを含める（描画と同じ。ne - ns + 1 日）", () => {
  assert.match(src, /tg\.style\.left = pct\(ns\); tg\.style\.width = pct\(ne - ns \+ 1\);/);
});

test("index.html: タブは スケジュール・ガントチャート・リスト・かんばん・稼働・設定 の順で、「プロジェクト」「ToDo」「ボード」はない", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  const tabs = [...html.matchAll(/<button role="tab" id="tab-([a-z]+)"[^>]*>([^<]+)<\/button>/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(tabs, ["schedule:スケジュール", "gantt:ガントチャート", "list:リスト", "kanban:かんばん", "workload:稼働", "settings:設定"]);
  assert.ok(!html.includes("tab-todo") && !html.includes("ToDo"));
  assert.ok(!html.includes("tab-board") && !html.includes("ボード"));
});

test("かんばん: タブ・描画・カードのドラッグ（drag.kind kb）・dropToColumn は changeStatus を通す。タブの切り替えで確認（pendingWait・pendingDone）を捨てる", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="tab-kanban"'));
  for (const k of ['screen === "kanban"', "data-kbcard", "data-kbcol", "function dropToColumn("]) assert.ok(src.includes(k), k);
  const i = src.indexOf('document.querySelector("nav").addEventListener("click"');
  const tab = src.slice(i, src.indexOf("});", i));
  assert.match(tab, /S\.pendingWait = null/);
  assert.match(fnSource("dropToColumn"), /changeStatus\(/);
});

test("ボードタブをなくした: app.js はボード画面とカードのドラッグを持たず、ボードの部品（views/board.js・planStatusAt・data-bcard・data-bcol）が残っていない", () => {
  assert.ok(!existsSync(new URL("../plugins/project-lens/src/ui/views/board.js", import.meta.url)), "views/board.js");
  const dnd = readFileSync(new URL("../plugins/project-lens/src/ui/dnd.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.ok(!/renderBoard|S\.screen === "board"|data-bcard|data-bcol|kind: "board"|clearBoardDrop/.test(src), "app.js");
  assert.ok(!/planStatusAt|BOARD_COLS/.test(dnd), "dnd.js");
  assert.ok(!/#view \.(board|colb|kc)\b/.test(css), "theme.css");
});

test("ToDo タブをなくした: app.js は ToDo 画面を描かず（renderTodo・S.screen === \"todo\" が無い）、右の列の結線はスケジュール画面だけで使う", () => {
  assert.ok(!src.includes("renderTodo"), "renderTodo の呼び出し");
  assert.ok(!/S\.screen [!=]== "todo"/.test(src), "ToDo タブの分岐");
  assert.ok(!src.includes('["schedule", "todo"]'), "ToDo タブの分岐（一覧）");
  assert.ok(!src.includes("S.taskEdit") && !src.includes("S.tdEditCol"), "編集欄の状態は持たない（タスクの変更は、ガントと同じ窓 S.tpop）");
});

test("右の列の候補の週（S.todoWeek）は、カレンダーの表示週が変わると、その週に付いて動く。右の列の ← → 今週（moveTodoWeek）は、候補の週だけを動かす", () => {
  const r = fnSource("render");
  assert.match(r, /const calWeek = mondayOf\(S\.sdate\); if \(calWeek !== lastCalWeek\) \{ lastCalWeek = calWeek; S\.todoWeek = calWeek; \}/);
  assert.ok(r.indexOf("S.todoWeek = calWeek") < r.indexOf("view.innerHTML = "), "描く前に決める");
  assert.match(src, /let lastCalWeek = mondayOf\(S\.sdate\);/);
  assert.ok(!fnSource("moveTodoWeek").includes("S.sdate"), "候補の週の移動は、カレンダーを動かさない");
});

test("app.js: S.pview は廃止し、S.screen の初期値は保存したタブ（保存が無ければ gantt。リストへ移る操作は S.screen = \"list\"）", () => {
  assert.doesNotMatch(src, /pview/);
  assert.match(src, /screen: loadStartup\(\) === "schedule" \? "schedule" : loadScreen\(\)/, "起動時の画面が schedule ならスケジュール、last なら前回のタブを保存から読む（保存が無ければ gantt）");
  assert.match(src, /S\.screen = "list"/);
});

test("app.js: 「完了を表示」（data-showclosed）は S.prefs.showClosed を反転して savePrefs し、描画へ渡す", () => {
  assert.match(src, /q\("\[data-showclosed\]"\)\) \{ S\.prefs = \{ \.\.\.S\.prefs, showClosed: !S\.prefs\.showClosed \}; savePrefs\(S\.prefs\); render\(\); return; \}/);
  assert.match(src, /showClosed: S\.prefs\.showClosed/);
});

test("app.js: プロジェクトを完了にしたとき（確認の pcok・見出しの data-pf=status）、戻し方を書いた通知を 1 回出す", () => {
  assert.ok(src.includes("を${to}にしました。見るには「完了を表示」を押すか、プロジェクトの選択で ${name} を選んでください") && !src.includes("見るには「完了・中止"), "文言（to は「完了」）");
  const pco = src.slice(src.indexOf('const pco = q("[data-pcok]")'), src.indexOf('const pco = q("[data-pcok]")') + 700);
  assert.match(pco, /closedMsg\(name, to\)/, "pcok は通知の文言を使う");
  const pf = src.slice(src.indexOf("if (el.dataset.pf) {"), src.indexOf("if (el.dataset.pf) {") + 500);
  assert.match(pf, /closedMsg\(/, "見出しの状態の選択も通知の文言を使う");
  assert.match(pf, /isProjectClosed/, "閉じた状態へ変えたときだけ");
});

test("app.js: 「完了したタスクを隠す」（data-hidedone）は S.prefs.hideDone を反転して savePrefs する。タブは render() の入口で、変わったときだけ saveScreen する", () => {
  assert.match(src, /q\("\[data-hidedone\]"\)\) \{ S\.prefs = \{ \.\.\.S\.prefs, hideDone: !S\.prefs\.hideDone \}; savePrefs\(S\.prefs\); render\(\); return; \}/);
  assert.match(src, /hideDone: S\.prefs\.hideDone/, "描画へ渡す値は、保存する好みから");
  assert.doesNotMatch(src, /S\.hideDone/, "保存しない二重の状態を持たない");
  const r = src.slice(src.indexOf("function render() {"), src.indexOf("function render() {") + 400);
  assert.match(r, /S\.screen !== savedScreen\) \{ savedScreen = S\.screen; saveScreen\(S\.screen\); \}/);
});

test("app.js: 描き直しのあとに drawDeps を呼び、バーへの mouseover・mouseout で focusDeps を呼ぶ。ドラッグの開始で線を隠す", () => {
  assert.match(src, /syncSticky\(\);[\s\S]{0,200}drawAllDeps\(\)/);
  assert.match(src, /view\.addEventListener\("mouseover"[\s\S]{0,300}focusDeps\(/);
  assert.match(src, /view\.addEventListener\("mouseout"[\s\S]{0,300}focusDeps\(/);
  assert.match(src, /classList\.add\("dep-hide"\)/);
  assert.match(src, /window\.addEventListener\("resize"[\s\S]{0,120}drawAllDeps/);
});

test("app.js: drawAllDeps は、マイルストーンの段 → 待ちラベルの折り返し → 線の順に呼ぶ（行の高さを確定してから線を引く）", () => {
  assert.match(src, /layoutMilestones\(bodies\);\s*layoutWaitLabels\(bodies\);\s*drawDeps\(bodies\);/);
});

test("app.js: resize は requestAnimationFrame で間引いて線を引き直す", () => {
  assert.match(src, /window\.addEventListener\("resize"[\s\S]{0,260}requestAnimationFrame/);
});

test("画面の文言: 「プロジェクト」タブはないので、稼働・ガントチャートの案内に「プロジェクト画面」「リスト表示で」を使わない", () => {
  const wl = readFileSync(new URL("../plugins/project-lens/src/ui/views/workload.js", import.meta.url), "utf8");
  const gt = readFileSync(new URL("../plugins/project-lens/src/ui/views/gantt.js", import.meta.url), "utf8");
  assert.doesNotMatch(wl, /プロジェクト画面から/);
  assert.doesNotMatch(gt, /リスト表示で追加/);
});

test("app.js: 右の列はスケジュールにだけあるので、開け閉め（togglePref）で横スクロールを戻さない（scrollToMorning でページが跳ぶため）", () => {
  const f = src.slice(src.indexOf("function togglePref"), src.indexOf("function togglePref") + 500);
  assert.ok(!f.includes("resetScroll"), f);
});

test("app.js: 設定タブの節の開閉は、toggle イベント（バブリングしないのでキャプチャ）で S.settingsClosed に記録して保存する。開閉では描き直さない", () => {
  assert.match(src, /settingsClosed: loadSettingsClosed\(\)/);
  assert.match(src, /renderSettings\(S\.data, today, \{ ruleError: S\.ruleError, closed: S\.settingsClosed, startup: S\.startup \}\)/);
  const i = src.indexOf('view.addEventListener("toggle"');
  assert.ok(i > 0);
  const fn = src.slice(i, i + 700);
  assert.match(fn, /matches\("details\[data-fold\]"\)/);
  assert.match(fn, /saveSettingsClosed\(/);
  assert.doesNotMatch(fn, /render\(\)/);
  assert.match(fn, /\}, true\);/, "キャプチャ");
});

// ---- 固定表示（ガント）: 画面のスクロールに対して、CSS の sticky で付ける ----
const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");

test("theme.css: ガントの待ちラベルは、幅の上限（14em）と「…」の省略を持たない（全文を出す）。折り返す class（.wrap2）は、通常の折り返しと、区切りのない長い語の折り返しを持つ", () => {
  const rule = css.match(/\.g-lane \.gwait-lab\{[^}]*\}/)[0];
  assert.ok(!rule.includes("14em") && !rule.includes("text-overflow:ellipsis") && !rule.includes("overflow:hidden"), rule);
  assert.ok(css.includes(".g-lane .gwait-lab.wrap2{white-space:normal;overflow-wrap:anywhere}"));
});

test("theme.css: ガントの固定表示の規則は #view の中だけ。見出し（.pgstick）は画面の縦スクロールに sticky、枠は横だけにスクロールする", () => {
  assert.match(css, /#view \.pgstick\{[^}]*position:sticky[^}]*top:calc\(var\(--hh,0px\) \+ var\(--th,0px\) \+ var\(--gh,0px\)\)/);
  assert.match(css, /#view \.gscroll\{[^}]*overflow-x:auto[^}]*overflow-y:hidden/);
  assert.doesNotMatch(css, /max-height:calc\(100vh - var\(--gsy/, "枠の高さを決める規則は持たない");
  assert.doesNotMatch(css, /--sbw|--gsy/, "枠の縦スクロールバーに合わせる変数は持たない");
  assert.match(css, /#view\{overflow-anchor:none\}/, "描き直しで縦の位置がずれないよう、スクロールアンカーを切る（実測: 切らないと 1 回の描き直しで +2px）");
});

test("app.js: pinTableHeads は日付軸（.g-head）をずらさない。syncSticky が --gh・--pgh を入れる（--ibh・--gt・--gsy・--sbw は使わない）", () => {
  const fn = stk.slice(stk.indexOf("function pinTableHeads"), stk.indexOf("let pinQueued"));
  assert.ok(fn.length > 50, "pinTableHeads を切り出せた");
  assert.doesNotMatch(fn, /g-head/);
  for (const v of ["--gh", "--pgh"]) assert.ok(stk.includes(`setProperty("${v}"`), `${v} を入れる`);
  for (const v of ["--gsy", "--sbw", "--ibh"]) assert.ok(!stk.includes(v), `${v} はもう使わない`);
});

test("app.js: 描き直しで、ガントの横のスクロール位置（scrollLeft）とページの縦の位置（scrollY）を保って戻す。全 .gscroll の横位置は alignGScrolls でそろえる", () => {
  const fn = src.slice(src.indexOf("function render()"), src.indexOf("function scrollToday"));
  assert.match(fn, /scrollLeft/);
  assert.match(fn, /window\.scrollY/);
  assert.match(fn, /window\.scrollTo\(0, /);
  assert.match(fn, /view\.style\.minHeight/, "描き直しの間、ページが縮んで scrollY が飛ばないようにする");
  assert.doesNotMatch(fn.replace('const wkTop = view.querySelector(".cal.wk")?.scrollTop;', "").replace("if (wk && wkTop != null) wk.scrollTop = wkTop;", ""), /scrollTop/, "ガントの枠は縦にスクロールしない（縦の位置を戻すのは、週表示のカレンダーの枠と「選んだ日の予定」の一覧だけ）");
  const al = stk.slice(stk.indexOf("function alignGScrolls"), stk.indexOf("function alignGScrolls") + 600);
  assert.match(al, /scrollLeft - /, "差があるときだけ代入する（ループしない）");
  assert.match(stk, /classList\.contains\("gscroll"\)\) return;\s+if \(aligned\.get\(gs\) === gs\.scrollLeft\)/, "そろえたときに起きる scroll は、そろえ直さない（動いている枠を引き戻さない）");
  assert.match(stk, /aligned\.set\(gs, gs\.scrollLeft\)/);
  assert.match(stk, /\}, true\);/, "scroll はバブルしないので、キャプチャで受ける");
});

// ---- 固定表示（リスト）: 名前・状態の行の中の、列見出しの複製 ----
test("app.js: リストの列見出しは、表を包む枠（.twrap）の先頭の複製（.thstrip）で固定する。複製は aria-hidden、横スクロールは translateX でそろえる。出す・隠すの JS（thStripOn・updateThStrips）は持たない", () => {
  assert.ok(stk.includes('className = "thin"') && stk.includes('className = "thc"'), "複製の中身(列の並び)を作る。複製の入れ物(.thstrip)は、renderList が aria-hidden つきで出す");
  assert.match(stk, /translateX\(\$\{-box\.scrollLeft\}px\)/);
  assert.ok(!(src + stk).includes("thStripOn") && !(src + stk).includes("updateThStrips"), "固定していないときは本物の thead に重なるので、出し分けは要らない");
  assert.ok(!stk.includes("is-scroll") && !stk.includes("--pst"), "表を横スクロールの枠にする案の名残がない");
  const pin = stk.slice(stk.indexOf("function pinTableHeads"), stk.indexOf("let pinQueued"));
  assert.match(pin, /classList\.contains\("tlist"\)\) continue/, "リストの表は pinTableHeads の対象外");
});

test("theme.css: 列見出しの複製の規則は #view の中だけ。複製は表の枠（.twrap）の中の sticky で、--ph（固定の行の高さ）の下に付く。リストの表を sticky・横スクロールの枠にする規則は持たない", () => {
  for (const rule of ["#view .pstick{position:sticky;top:calc(var(--hh,0px) + var(--th,0px))", "#view .pstick .prow{display:flex", "#view .pstick .phead{margin:", "#view .thstrip{position:sticky;top:calc(var(--hh,0px) + var(--th,0px) + var(--ph,0px))", "#view .twrap{padding-bottom:calc(var(--sh,0px) + var(--sb,0px))}", "#view .twrap > .tscroll{margin-bottom:calc(-1 * (var(--sh,0px) + var(--sb,0px)))}", "#view .thstrip .thin{display:flex"]) assert.ok(css.includes(rule), rule);
  assert.ok(!css.includes("#view .thstrip.on") && !css.includes("position:absolute;top:100%"), "出し分け（.on）と絶対配置は持たない");
  assert.ok(!css.includes("is-scroll") && !css.includes(".tscroll.tlist"), "表を枠にする規則の名残がない");
});

// ---- 固定表示の見直し（ブランチ全体のレビューの指摘） ----
test("app.js: --gt は使わない（ガントの枠の高さを決める変数は、もう持たない）", () => {
  assert.ok(!stk.includes('setProperty("--gt"'), "--gt はもう使わない");
  assert.doesNotMatch(css, /--gt\b/);
});

test("app.js: 下の帯の高さ（syncIbh・--ibh）は、ガントの枠の高さを決めなくなったので持たない", () => {
  assert.ok(!src.includes("syncIbh") && !src.includes("--ibh"));
  assert.doesNotMatch(css, /--ibh/);
});

test("app.js: 複製は .twrap の子で、syncThStrips が --ph（固定の行の高さ）と --sh（複製の高さ）を入れる", () => {
  assert.ok(stk.includes('wrap?.querySelector(":scope > .thstrip")'),"複製は .twrap の先頭の子（sticky の基準）");
  const start = stk.indexOf("function syncThStrips");
  const fn = stk.slice(start, stk.indexOf("\n}\n", start));
  assert.match(fn, /setProperty\("--ph"/);
  assert.match(fn, /setProperty\("--sh"/);
  assert.doesNotMatch(fn, /appendChild\(strip\)/, "固定の行の子にしない");
});


// ---- ページの先頭でも、固定の行が、固定したときと同じ位置にある（スクロールの始めに、固定の行が動かない） ----
test("theme.css: ヘッダーは、どの画面でも、ページの先頭で固定したときと同じ位置（上端 0）にある（body の上の余白 8px = ヘッダーの負の margin）。ガント・リスト（.ptool がある画面）では、ヘッダーとフィルタ行の間も詰める", () => {
  assert.ok(css.includes("body{padding-block:8px 76px}") && !css.includes("padding-block:16px 76px"), "body の上の余白は、どの画面でも 8px（下は依頼の帯の分）");
  assert.ok(css.includes("header.top{position:sticky;top:0;z-index:20;background:var(--bg);padding:8px 0;margin-block:-8px 0}"));
  assert.ok(!css.includes("body:has(.ptool)"), "画面ごとに余白を変えない");
  for (const rule of [
    ".wrap:has(.ptool),.wrap:has(.stop){gap:0}",
    "#banner:not(:empty){margin-block:8px}",
    "#view section.panel:has(> .gtop),#view section.panel:has(> .pstick),#view section.panel:has(> .stop){padding-top:0}",
    "#view section.panel > .pstick{padding-top:20px}",
    "#view section.panel > .gtop{padding-top:22px}",
    "#view .cols>.side{margin-top:8px}",
  ]) assert.ok(css.includes(rule), rule);
  const section = css.slice(css.indexOf("/* ページの先頭でも"));
  assert.ok(section.length > 100, "節がある");
  assert.ok(!section.includes("border-top-width:0") && !section.includes("border-top-left-radius:0"), "カードの上端の線と角丸は消さない");
  for (const line of section.split(/\r?\n/).filter((l) => l.includes("{") && !l.startsWith("/*"))) assert.match(line, /^(\.wrap:has\(\.ptool\)|#banner|#view)/, line);
});

test("theme.css: ガントは、リストと同じく、プロジェクトごとに 1 枚のカード（section.pg）に分け、カードの間を 16px 空ける。操作の帯（.gtop）も 1 枚のカード。外側の panel は枠を持たず、.gtop の sticky の範囲としてだけ残す", () => {
  for (const rule of [
    "#view section.panel:has(> .gtop){background:none;border:0;border-radius:0;padding:0}",
    "#view section.panel > .gtop{padding-inline:16px;margin-bottom:16px;background:var(--surface);border:1px solid var(--line);border-radius:10px}",
    "#view section.pg{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:0 16px 16px}",
    "#view section.pg + section.pg{margin-top:16px}",
    "#view section.pg > .pgstick{padding-top:18px}",
  ]) assert.ok(css.includes(rule), rule);
});

test("theme.css: スケジュールのタスクの編集欄（.tedit・.te-*）と、予定との差のバー（.acbar・.acsum）の規則は持たない", () => {
  assert.ok(!css.includes(".tedit") && !css.includes(".te-grid") && !css.includes("tedit-detail"), "編集欄");
  assert.ok(!css.includes(".acbar") && !css.includes(".acsum") && !css.includes(".acbarwrap"), "予定との差のバー");
  assert.ok(css.includes("#view #mtgslot:not(:empty){scrollbar-gutter:stable}"));
  assert.ok(!/\.danger-zone\{[^}]*\}[^]*\.danger-zone\{/.test(css), ".danger-zone を二重に定義しない");
});

test("app.js: 編集欄の期限・回答予定日・状態のボタン（data-qdue・data-qexp・data-qst）と、その処理（setDateField・quickDates）は持たない。状態は窓の選択欄（change → changeStatus）", () => {
  for (const k of ["data-qdue", "data-qexp", "data-qst", "setDateField", "quickDates", "data-tedit"]) assert.ok(!src.includes(k), k);
  assert.ok(src.includes('if (f === "status") { changeStatus(id, el.value); return; }'), "状態の選択欄は changeStatus");
});

// ---- 固定表示（ガント）: 日付軸の複製（.gstrip）----
test("app.js: 日付軸の複製（.gstrip）を syncSticky が作り直し、alignGScrolls が複製の横位置（translateX）を更新する", () => {
  assert.ok(stk.includes("function syncGStrips") && stk.includes("function updateGStrip"));
  const sync = stk.slice(stk.indexOf("function syncSticky"), stk.indexOf("function syncThStrips"));
  assert.match(sync, /syncGStrips\(\)/);
  const upd = stk.slice(stk.indexOf("function updateGStrip"), stk.indexOf("function updateGStrip") + 500);
  assert.match(upd, /translateX\(\$\{-gs\.scrollLeft\}px\)/);
  const al = stk.slice(stk.indexOf("function alignGScrolls"), stk.indexOf("const aligned = new WeakMap"));
  assert.match(al, /updateGStrip\(/, "そろえた枠の複製も動かす");
  assert.ok(stk.includes('className = "gsl"') && stk.includes('className = "gsv"'), "複製は、左の空き(.gsl)と窓(.gsv)の 2 つ");
  assert.match(stk, /\.g-head \.g-lane/, "本物の日付軸の行を写す");
  assert.match(stk, /removeAttribute\("id"\)/, "複製の中の id は外す（重複を避ける）");
});

test("theme.css: .gstrip は sticky で、top に --pgh を含み、複製の窓は本物の幅で隠す", () => {
  assert.match(css, /#view \.gstrip\{[^}]*position:sticky[^}]*top:calc\(var\(--hh,0px\) \+ var\(--th,0px\) \+ var\(--gh,0px\) \+ var\(--pgh,0px\)\)[^}]*display:flex/);
  assert.match(css, /#view \.gstrip \.gsl\{[^}]*width:var\(--lw\)/);
  assert.ok(css.includes("#view .gwrap{padding-bottom:calc(var(--sh,0px) + var(--sb,0px))}") && css.includes("#view .gwrap > .gscroll{margin-bottom:calc(-1 * (var(--sh,0px) + var(--sb,0px)))}"), "横スクロールバーの高さ(--sb)も、sticky の範囲から除く（複製が表・枠のスクロールバーに重ならない）");
  assert.ok(stk.includes('setProperty("--sb"'), "syncGStrips・syncThStrips が --sb を入れる");
  assert.match(css, /#view \.gstrip \.gsv\{[^}]*overflow:hidden/);
});

// ---- 上の帯: 1 行（チップはない） ----
test("theme.css・app.js: 上の帯は 1 行の flex（.ptool-row。狭い幅では折り返す）。チップの規則・横スクロールのコードは残っていない", () => {
  assert.match(css, /#view \.ptool\{[^}]*display:flex/);
  assert.match(css, /#view \.ptool \.ptool-row\{[^}]*display:flex[^}]*flex-wrap:wrap[^}]*min-width:0/);
  for (const gone of ["chips-row", "ptool-end"]) assert.ok(!css.includes(gone), `theme.css に ${gone} が残っていない`);
  for (const gone of ["chips-row", "chipsLeft"]) assert.ok(!src.includes(gone), `app.js に ${gone} が残っていない`);
});

test("theme.css: 日付軸の複製（.gstrip、z-index:6）は、本物の日付軸（.g-head、z-index:5）より上に描く（同じ値だと、境目で本物が複製の上に描かれ、目盛りが見出しの下へ滑り込む。実測）", () => {
  assert.match(css, /#view \.g-head\{[^}]*z-index:5/);
  assert.match(css, /#view \.gstrip\{[^}]*z-index:6/);
});

test("app.js: alignGScrolls は、代入で値が変わったときだけ aligned に記録する（右端で丸められて変わらないとき、古い値が残って、あとの本物のスクロールを飲み込まない）", () => {
  const al = stk.slice(stk.indexOf("function alignGScrolls"), stk.indexOf("const aligned = new WeakMap"));
  assert.match(al, /const before = gs\.scrollLeft/);
  assert.match(al, /if \(gs\.scrollLeft !== before\) aligned\.set\(gs, gs\.scrollLeft\)/);
});

test("app.js: プロジェクト名のプルダウン（data-projectpick）で絞り込む。大項目の絞り込み（S.group・data-groupfilter）はもう持たない", () => {
  assert.match(src, /el\.dataset\.projectpick !== undefined\) \{ S\.filter = el\.value; S\.resetScroll = true; render\(\); return; \}/);
  assert.ok(!src.includes("S.group") && !src.includes("groupfilter") && !src.includes("group: \"all\""), "大項目の絞り込みの状態を持たない");
});

// チェックリストの編集欄のイベントは、Task 6 の属性（data-ck*）を読んで、edit.js の関数に載せる（動作は実ブラウザで確認する）
test("app.js: チェックリストの編集欄のイベントをつなぐ（開閉・チェック・文言・削除・追加・並び替え）。変換確定の Enter では追加しない", () => {
  for (const a of ["[data-cktoggle]", "dataset.ckdone", "dataset.cktext", "[data-ckdel]", "dataset.ckadd", "[data-ckmv]"]) assert.ok(src.includes(a), a);
  for (const f of ["addChecklistItem", "updateChecklistItem", "removeChecklistItem", "moveChecklistItem"]) assert.ok(src.includes(f), f);
  assert.match(src, /e\.isComposing/);
  assert.match(src, /checkOpen: S\.checkOpen/, "リストの展開の状態を描画に渡す");
  assert.match(src, /S\.checkOpen = new Set\(\)/);
});

// ---- 全体レビューの修正（M1・M3・M4） ----

test("focusSelector: チェックリストのチェック・削除・展開ボタンも、描き直しのあとにフォーカスを戻せる（キーボードで操作しても位置を見失わない）", () => {
  const fn = fnSource("focusSelector");
  for (const k of ["d.ckdone", "d.ckdel", "d.cktoggle"]) assert.ok(fn.includes(k), k);
});

test("theme.css: 画面のガントのラベル（⠿・ID・名前・×の 4 列）では、チェックリストの線を名前の列（3 列目）に置く", () => {
  assert.match(css, /\.g-label\[data-mvrow\] \.ck-meter\{grid-column:3\/-1\}/);
});

test("theme.css: 幅 860px 以下で、リストのチェックリストの展開行（.ck-tr）は全幅にする", () => {
  assert.match(css, /\.tbl\.edit tr\.ck-tr>td\{grid-column:1\/-1;padding-left:0\}/);
});

test("theme.css: リストの状態の欄は、In Progress が切れない最小幅を持つ。確認の行（.askrow）は、860px 以下でも全幅", () => {
  const m = css.match(/\.tbl\.edit td\[data-l="状態"\] select\{min-width:([\d.]+)em\}/);
  assert.ok(m && Number(m[1]) >= 9, m?.[0]);
  const narrow = css.slice(css.search(/@media\(max-width:860px\)\{\r?\n {2}\.tbl\.edit thead/));
  assert.match(narrow.slice(0, narrow.search(/\r?\n\}/)), /\.tbl\.edit tr\.askrow>td\{grid-column:1\/-1\}/);
  // 確認の行は表の全幅なので、中身（.askwrap）を、横スクロールの表示中の範囲の左端に付け、枠の幅に収める（左端に置くと、右へスクロールしたとき画面の外に出る）
  assert.ok(css.includes("#view .twrap > .tscroll{container-type:inline-size}"));
  assert.match(css, /\.tbl\.edit tr\.askrow \.askwrap\{position:sticky;left:0;width:max-content;max-width:min\(60em,100cqw - 16px\)\}/);
});

test("app.js: リストの確認の行（askrow）の中のクリックで、待ち先・Done の確認（pendingWait・pendingDone）を捨てない。捨てるのは、やめる・確定・タブの切り替え・取っ手だけ", () => {
  const clicks = src.slice(src.indexOf('view.addEventListener("click"'));
  const body = clicks.slice(0, clicks.search(/\r?\n\}\);/));
  assert.deepEqual(body.match(/S\.pendingWait = null[^\r\n]*/g), ['S.pendingWait = null; render(); return; }']);
  assert.ok(body.includes('if (q("[data-waitno]")) { S.pendingWait = null;'), "やめる（data-waitno）だけが待ち先の入力を閉じる");
  // 画面の外のクリック（キャプチャ段階）は、待ち先・Done の確認に触れない
  const outside = src.slice(src.indexOf('document.addEventListener("click", (e) => {'));
  assert.ok(!outside.slice(0, outside.indexOf("}, true);")).includes("pending"));
  // 行の並べ替え（ドラッグ）は、data-mvrow の行だけを対象にする（askrow には data-mvrow を付けない）
  assert.match(src, /s\.dataset\.mvrow/);
});

test("app.js: 日付の欄（data-date）は、キャプチャ段階の change で parseDateInput により YYYY-MM-DD に直し、読めないときは元の値に戻して通知し、ほかの処理に渡さない。Enter の確定も先に直す。「📅」は showPicker（使えないときは focus・click）", () => {
  const fn = src.slice(src.indexOf("function normalizeDateField(el)"), src.indexOf("function normalizeDateField(el)") + 600);
  assert.ok(fn.includes("parseDateInput(v)") && fn.includes("el.value = iso") && fn.includes("el.value = el.defaultValue") && fn.includes("日付は 2026/10/20 の形で入力してください"), fn);
  assert.match(src, /if \(el\.matches\?\.\("\[data-date\]"\) && !normalizeDateField\(el\)\) e\.stopImmediatePropagation\(\);\r?\n\};/);
  assert.match(src, /if \(!normalizeDateField\(e\.target\)\) \{ e\.preventDefault\(\); e\.stopImmediatePropagation\(\); \}\r?\n\};/);
  for (const ev of ["change", "keydown", "click"]) assert.match(src, new RegExp(`root\\.addEventListener\\("${ev}", date\\w+Capture, true\\)`), `view と #addpop の両方に、キャプチャで付ける: ${ev}`);
  assert.ok(src.includes("try { pick.showPicker(); } catch { pick.focus(); pick.click(); }"));
  assert.ok(src.includes('field.dispatchEvent(new Event("change", { bubbles: true }))'), "選んだ日は、文字の欄の change として流す");
  assert.ok(src.indexOf("function normalizeDateField") < src.indexOf('root.addEventListener("change", onChangeSoon);'),"ほかの change の処理より前に登録する");
  assert.ok(!src.includes("validity.badInput"), "日付の欄の部分入力の判定は持たない（文字の欄のため）");
});

test("app.js: タスク追加は、ヘッダーのボタンからだけ開く（空き時間を押す経路 data-free・data-freedate を持たない）。addTaskFull で確定し、Enter は変換確定中は確定しない", () => {
  for (const s of ["data-free", "freedate", "snapFreeStart"]) assert.ok(!src.includes(s), s);
  assert.ok(src.includes("addTaskFull(d, input)") && !src.includes("addUrgentTask"), "作業枠は作らない（addTaskFull）");
  assert.ok(src.includes("aptask: () => submitTaskAdd({ keepOpen: false })") && src.includes("!imeActive(e)"), "Enter は data-enter=aptask で確定。変換中は確定しない");
});

test("app.js: タスクを押して選ぶ状態（S.picked・data-pick・body.picking）を持たない。右の列の行は data-dragtask でドラッグする", () => {
  for (const s of ["picked", "data-pick]", "dataset.pick", "picking"]) assert.ok(!src.includes(s), s);
  assert.ok(src.includes('e.target.closest("[data-dragtask]")'));
  assert.ok(!css.includes("picked") && !css.includes("picking") && !css.includes("data-pick"), "theme.css にも残さない");
});

test("app.js・theme.css: ヘッダーの「＋ 追加」は、塗りの強調ボタン（btn primary）。hover でも文字が背景と同じ色にならない。暗い配色でも読める文字色", () => {
  assert.ok(src.includes('<button class="btn primary" data-addmenu'));
  const rule = (sel) => css.slice(css.indexOf(sel + "{"), css.indexOf("}", css.indexOf(sel + "{")));
  assert.ok(rule(".btn.primary").includes("background:var(--accent)") && rule(".btn.primary").includes("color:var(--on-accent)"), rule(".btn.primary"));
  assert.ok(rule(".btn.primary:hover,.btn.primary:focus-visible").includes("color:var(--on-accent)"), "hover の .btn:hover（文字が accent）で、塗りと文字が同じ色にならない");
  assert.equal(css.split("--on-accent:").length - 1, 3, "明るい配色と、暗い配色の 2 か所");
});

test("theme.css: 週表示の今日の列は背景色を持たず、上端の線（--accent）だけで示す", () => {
  const rule = (sel) => css.slice(css.indexOf(sel + "{"), css.indexOf("}", css.indexOf(sel + "{")));
  const today = rule(".week .col.today");
  assert.ok(!today.includes("background") && today.includes("inset 0 5px 0 var(--accent)"), today);
  assert.ok(!css.includes("--today-col"));
});

test("theme.css: 空き時間のボタン（button.free）と凡例の空き時間（.sw.free）の規則を持たない", () => {
  assert.ok(!css.includes("button.free") && !css.includes(".sw.free"));
});

test("app.js: ヘッダーの「＋ 追加」の「タスク追加」は、data-addpop で窓を開く。clearSel() で選択を外すが、画面（タブ・日）は移さない", () => {
  assert.ok(src.includes('data-addpop="task">タスク追加</button>'));
  const body = fnSource("openAddPop");
  assert.match(body, /clearSel\(\)/);
  assert.ok(!/S\.screen = |S\.sdate = /.test(body), "タブ・日を移さない");
  assert.match(src, /const ap = e\.target\.closest\("\[data-addpop\]"\);\s*\n\s*if \(ap\) \{ closeAddMenu\(\); openAddPop\(ap\.dataset\.addpop\); return; \}/);
});

// ---- 2 ファイル（共有・個人）を開く ----
test("app.js: 画面は createPairStore で 2 つのファイルを開く。開始画面は、足りない方を選ぶボタン（data-open=\"shared\"・\"personal\"）と案内を出す", () => {
  assert.match(src, /const store = createPairStore\(\);/);
  assert.ok(!src.includes("createStore("), "1 ファイルのストアは使わない");
  assert.ok(src.includes('data-open="shared"') && src.includes('data-open="personal"'));
  assert.ok(src.includes("共有ファイルを選んでください") && src.includes("個人ファイルを選んでください"));
  const ss = src.slice(src.indexOf("function startScreen"), src.indexOf("const scheduleOpts"));
  assert.match(ss, /store\.missing\(\)/, "案内は、足りない方だけ");
  assert.match(ss, /data-reopen/);
  assert.match(ss, /S\.last\?\.\[w\]\?\.name/, "前回のファイルを開くは、足りない方に記憶があるときだけ");
  assert.ok(!src.includes("data-openfile"), "「別のファイルを開く」の 1 つのボタンは持たない");
});

test("app.js: ファイルを選ぶと store.choose(which)。2 つ揃ったら（データが返ったら）loaded、揃わなければ開始画面のまま", () => {
  const fn = src.slice(src.indexOf("async function openFile"), src.indexOf("async function startup"));
  assert.match(fn, /store\.choose\(which\)/);
  assert.match(fn, /if \(data\) \{ loaded\(data\);/);
  const vc = src.slice(src.indexOf('if (q("[data-reopen]"))'), src.indexOf("/* プロジェクト画面 */"));
  assert.match(vc, /!S\.data && q\("\[data-open\]"\)/, "開始画面のボタンは、プロジェクトの data-open（絞り込み）より先に、データが無いときだけ扱う");
  assert.match(vc, /openFile\("choose", pick\.dataset\.open\)/);
  const fb = src.slice(src.indexOf('$("filebar").addEventListener("click"'), src.indexOf('$("banner").addEventListener("click"'));
  assert.match(fb, /openFile\("choose", pick\.dataset\.open\)/);
  const bar = src.slice(src.indexOf('$("filebar").innerHTML'), src.indexOf('$("filebar").innerHTML') + 1200);
  assert.ok(bar.includes("renderFileChips(") && !bar.includes("data-open="), "上部のバーのファイルを選ぶボタンは、札の詳細（views/filechips.js）の中にある");
});

test("app.js: 「JSON を書き出す」（data-download）は、直接保存できるブラウザでも出す（編集の前に取る控え）", () => {
  const line = src.split(/\r?\n/).find((l) => l.includes('$("filebar").innerHTML'));
  assert.ok(line.includes("data-download") && line.includes("JSON を書き出す"));
  assert.ok(!line.includes("showOpenFilePicker"), "直接保存の可否で出し分けない");
});

test("app.js: 読み直し（「更新」・バナーの再読込）は、失敗しても sync.reset() する（破棄すると伝えた編集を、あとで当て直さない）", () => {
  const fn = src.slice(src.indexOf("async function reloadFile"), src.indexOf("async function reloadFile") + 800);
  assert.ok(fn.length > 50);
  assert.match(fn, /catch \(e\) \{[^}]*\}\s*sync\.reset\(\);/, "reset は try の外（例外のときも通る）");
  assert.equal((src.match(/store\.reload\(\)/g) ?? []).length, 1, "store.reload を呼ぶのは reloadFile だけ");
  assert.match(src, /\[data-refresh\][\s\S]{0,400}reloadFile\(/);
  assert.match(src, /\[data-reload\][\s\S]{0,200}reloadFile\(/);
});

test("app.js: 共有に無い枠の削除は、確認（S.pendingOrphan）を挟んで apply で保存し、読み直し・他の更新の取り込みでもバナーを出し直す", () => {
  assert.match(src, /data-orphan-clear\]"\)\) \{ S\.pendingOrphan = true/);
  assert.match(src, /data-orphan-ok[\s\S]{0,200}apply\(\(d\) => removeOrphanSessions\(d\)/);
  assert.match(src, /setData: \(d\) => \{ S\.data = d; if \(!sync\.failed\) refreshBanner\(\)/);
  assert.match(src, /else \{ S\.pendingOrphan = false; refreshBanner\(\); \}\s*render\(\);/, "reloadFile の成功でも出し直し、確認の状態は下ろす");
  assert.match(src.slice(src.indexOf("function loaded(")), /S\.pendingOrphan = false;\s*refreshBanner\(\)/, "loaded も確認の状態を下ろす");
  // 失敗の案内（再読込・書き出しのボタンつき）は、削除のボタンで上書きしない。削除の UI は検証の注意（validated）にだけ付く
  assert.match(src, /const orphans = actions\.validated \?/);
  assert.match(src, /const again = \(\) => banner\(S\.banner\.msg, S\.banner\.actions\)/);
  assert.match(src, /data-orphan-clear\]"\)\) \{ S\.pendingOrphan = true; again\(\); \}/, "押しても検証の結果で上書きしない");
  assert.match(src, /if \(!msg && !actions\.validated && S\.data\) \{ refreshBanner\(\); return; \}/, "空の文は、検証の結果の出し直し");
});

test("app.js: 直接保存できないブラウザの書き出しは exportFiles の 2 ファイルを続けて落とし、読み込みは 2 ファイルを dataFromTexts で結合する（1 ファイルを丸ごとデータにしない）", () => {
  const dl = src.slice(src.indexOf("function downloadJson()"), src.indexOf("/** 保存と読み直し"));
  assert.match(dl, /exportFiles\(S\.data\)/);
  assert.match(dl, /a\.download = name/);
  assert.doesNotMatch(dl, /"data\.json"/, "名前は exportFiles が決める");
  assert.match(src, /<input type="file" multiple /);
  assert.match(src, /dataFromTexts\(texts, /);
  assert.doesNotMatch(src, /loaded\(JSON\.parse/);
});

test("app.js: 開いた画面で別のファイルを選べなかったときは、通知で知らせる。読み直せない案内は、画面が古い可能性を伝える", () => {
  assert.match(src, /if \(S\.data\) toast\(S\.openError\)/);
  assert.match(src, /読み直せません: \$\{err\.message\}（画面の内容は、まだファイルと違う可能性があります）/);
});

test("app.js: 読み直しの描き直しを、打ちかけの入力の間は待たせる（isEditing → flush・rendered）。突発タスクの入力は、確定（change）で下書きに残す", () => {
  const editing = src.slice(src.indexOf("function isEditing("), src.indexOf("function isEditing(") + 500);
  assert.match(editing, /document\.activeElement/);
  assert.match(editing, /view\.contains\(/);
  assert.match(editing, /\.value !== [^\n]*\.defaultValue/);
  assert.match(src, /createSync\(\{[\s\S]{0,400}isEditing[,\s}]/, "createSync に isEditing を渡す");
  const render = src.slice(src.indexOf("function render() {"), src.indexOf("function render() {") + 300);
  assert.match(render, /sync\.rendered\(\)/, "ほかの理由の描き直しで、待たせた描き直しを捨てる");
  assert.match(src, /const flushSoon = \(\) => setTimeout\(\(\) => \{ if \(!pressing\) sync\.flush\(\); \}, 0\);/, "setTimeout で、change の処理・フォーカスの移動のあとに flush。押している間はしない");
  assert.match(src, /view\.addEventListener\("focusout", flushSoon\)/, "フォーカスが移り終わってから flush");
  assert.match(src, /view\.addEventListener\("change", flushSoon\)/, "change の処理（setTimeout）のあとで flush");
  assert.ok(src.indexOf('root.addEventListener("change", onChangeSoon);') < src.indexOf('view.addEventListener("change", flushSoon)'), "onChange の登録が先（同じ change で onChange のあとに flush が走る）");
  // マウスで押したボタンを、描き直しで消さない（押す → change・focusout → 描き直し → 離す、だとクリックが届かない）。離したあと（click の処理のあと）に flush
  assert.match(src, /document\.addEventListener\("pointerdown", [^\n]*pressing = true[^\n]*, true\)/);
  assert.match(src, /document\.addEventListener\("pointerup", release, true\)/);
  assert.match(src, /document\.addEventListener\("pointercancel", release, true\)/);
  assert.match(src, /const release = \(\) => \{ if \(!pressing\) return; pressing = false;[^\n]*flushSoon\(\); \};/);
  assert.match(src, /pointerdown[^\n]*setTimeout\(release, \d+\)/, "離した知らせが来なくても、待たせた描き直しを失わない");
  const onChange = src.slice(src.indexOf("function onChange(el) {"), src.indexOf("function onChange(el) {") + 1500);
  assert.ok(!onChange.includes("data-ug") && !src.includes("d.ug"), "上部の入力欄の下書き・フォーカス保持は無い（窓は、読み直しの描き直しで作り直されない）");
});

test("app.js: スケジュールを開いたとき（resetScroll）と、日表示・週表示を切り替えたときは、今の時刻によらず 08:00 へ。日表示はページを、固定の段（stackBottom）のすぐ下まで。週表示は、カレンダーの枠（.cal.wk）の scrollTop を、日付の見出し・期限の行（--dh-h・--due-h）のすぐ下まで動かす", () => {
  const r = fnSource("render");
  assert.match(r, /morning = reset \|\| \(wkTop == null\) !== !wk;/);
  assert.ok(r.includes('if (morning && S.screen === "schedule") scrollToMorning();'), r);
  const fn = fnSource("scrollToMorning");
  assert.ok(fn.includes("pc(MORNING)") && fn.includes("stackBottom()") && !fn.includes("clock()"), fn);
  assert.match(fn, /const wk = view\.querySelector\("\.cal\.wk"\);/);
  assert.match(fn, /wk\.scrollTop = Math\.max\(0, wk\.scrollTop \+ y - wk\.getBoundingClientRect\(\)\.top - cssPx\("--dh-h"\) - cssPx\("--due-h"\)\);/);
  assert.ok(fn.indexOf("wk.scrollTop =") < fn.indexOf("stackBottom()"), "週表示は枠を動かし、ページの位置の計算には進まない");
  assert.match(src, /const MORNING = 8 \* 60;/);
  assert.ok(!src.includes("scrollToNow"));
});

test("theme.css: カレンダーの高さは固定（日・週とも 1 時間 88px・15 分 22px で 2112px）。画面の高さに合わせて縮めない。15 分・30 分未満の枠は、時刻と件名を 1 行に並べる", () => {
  assert.ok(css.includes(".cal{position:relative;--calh:2112px}") && !css.includes(".cal.wk{--calh:"));
  assert.ok(css.includes("#view .cal .blk.short .tm{display:inline;margin-right:4px}"));
});

test("app.js: 作業枠のブロック（data-dragsess・data-actbar）の押下は、枠を選ばない。選択の状態・規則と、タスクの編集欄・枠の実績の入力欄は持たない", () => {
  assert.ok(!src.includes("data-tedit-open") && !src.includes("teditOpen") && !src.includes("data-tedit-close"), "「タスクを編集」のボタン・編集欄の「閉じる」は持たない");
  for (const old of ["selSess", "selectSession", "sessionSelection", "selectionKey", "revealSelection", "askClearAct", "deleteSelected", "actualFormTask", "data-actsave", "data-askclear", 'q("[data-actclear]")', "data-acclose"]) assert.ok(!src.includes(old), old);
  assert.ok(!src.includes('q("[data-dragsess],[data-actbar]")'), "枠を押したときの選択の処理は無い");
});

test("app.js: ドラッグ・下端のサイズ変更の始まりに、実績のブロックは入れない", () => {
  const dragLine = src.split("\n").find((l) => l.includes('e.target.closest("[data-dragtask]")'));
  assert.ok(dragLine && !/actbar|ghost|mact/.test(dragLine), dragLine);
  const rzLine = src.split("\n").find((l) => l.includes('e.target.closest("[data-rz]")'));
  assert.ok(rzLine && !/actbar|ghost|mact/.test(rzLine), rzLine);
});

test("theme.css: 実績（.blk.task.act・会議の .blk.mtg.act）は、選んだ日の予定の記録済みの行と同じ（グレーの背景・左の 6px の帯（タスクは青緑・会議は緑）・ほかの辺は細い線・件名も時刻も灰（--muted））。白の文字の規則は残さない。凡例の見本も同じ。色は変数だけ（ダーク配色でも読める）", () => {
  assert.ok(!css.includes("pghost"), "実績とずれた予定の影の規則は無い");
  assert.ok(css.includes(".blk.task.act{background:var(--line-soft);color:var(--muted);border:1px solid var(--line);border-left:6px solid var(--accent)}"));
  assert.ok(css.includes(".sw.act{background:var(--line-soft);border:1px solid var(--line);border-left:6px solid var(--accent)}"));
  assert.ok(css.includes(".blk.mtg.act{background:var(--line-soft);color:var(--muted);border:1px solid var(--line);border-left:6px solid var(--meeting-act)}"));
  assert.ok(css.includes(".sw.mtgact{background:var(--line-soft);border:1px solid var(--line);border-left:6px solid var(--meeting-act)}"));
  assert.ok(css.includes(".blk.act .tm{color:var(--muted);opacity:1}"), "時刻の行は灰（不透明度で薄めない）");
  assert.ok(!/.(blk.(task|mtg).act|sw.(act|mtgact)){[^}]*(--on-accent|background:var(--(accent|meeting-act)))/.test(css), "実績のブロック・見本に、塗りつぶしと白の文字は残さない");
  assert.equal((css.match(/--meeting:#[0-9A-F]{6};/g) ?? []).length, 3, "会議は単色（ライト・ダーク 2 か所）");
  assert.ok(css.includes(".blk.act .nw{color:inherit}"), "実績の上の「いま」はブロックの文字色");
  assert.ok(css.includes(".sw.mtgact{"));
});

test("schedule.js・theme.css: 実績とずれた予定の影（pghost）・凡例の「実績とずれた予定」は持たない。ドラッグの見本の .ghost の規則はそのまま", () => {
  const sc = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  assert.ok(!/pghost|data-ghost|data-mghost|data-lockghost|実績とずれた/.test(sc), "schedule.js に影は無い");
  assert.ok(!/class="[^"]*\bghost\b/.test(sc), "schedule.js の class に ghost が残っていない");
  assert.ok(css.includes(".ghost{position:absolute;left:2px;right:2px;border:2px dashed var(--accent);background:var(--accent-soft);border-radius:5px;font-size:12px;padding:2px 6px;color:var(--accent);pointer-events:none;z-index:5}"), "ドラッグの見本の規則はそのまま");
});


test("theme.css: スケジュールの凡例の色の見本は 18×14px（線・点線・塗りは .sw の規則のまま）。文字は 12px。現在時刻の線は高さ 0 のまま、行の中央に置く（#view の中だけ）", () => {
  assert.ok(css.includes("#view .toolbar .slegend{margin:0 0 0 10px;gap:2px 12px;font-size:12px}"));
  assert.ok(css.includes("#view .toolbar .slegend .sw{width:18px;height:14px;margin-right:5px}"));
  assert.ok(css.includes("#view .toolbar .slegend .sw.now{height:0}"));
  assert.ok(!css.includes("#view .toolbar .slegend .sw{width:14px"), "小さい見本の規則を残さない");
});

test("theme.css: カレンダーの上の入力欄（#mtgslot）は、中身があるとき、ヘッダーと操作の行の下に固定する（#view の中だけ）", () => {
  assert.ok(css.includes("#view #mtgslot:not(:empty){position:sticky;top:calc(var(--hh,0px) + var(--stop-h,0px));"));
});

test("app.js: 古い確認・開始/終了のボタンは持たない。プロジェクト画面にも now を渡す", () => {
  for (const old of ["data-session-actual", "data-confirm", "confirmTodaySession", "confirmSession", "confirmMeeting"]) assert.ok(!src.includes(old), old);
  assert.match(src, /renderProjects\(S\.data, today, \{[^}]*now: clock\(\)/);
  assert.ok(!src.includes("data-rec-start") && !src.includes("data-rec-end") && !src.includes("startActual") && !src.includes("stopActual"), "「開始」「終了」は持たない");
});

test("theme.css: 作業枠・会議のブロックは、短い枠でも 14px の高さで描く（#view の中だけ）", () => {
  assert.ok(css.includes("#view .cal .blk{min-height:14px}"));
});

// ---- 24 時間の軸と、カレンダーの上の入力欄の固定（レビューの指摘） ----
test("sticky.js・theme.css: スケジュールは、ヘッダー・操作の行（.stop）・入力欄（#mtgslot）・週表示の日付の見出し（と左端のセル）を積んで固定する。高さは --stop-h・--slot-h・--dh-h に測る。規則は #view の中だけ", () => {
  assert.match(stk, /root\.setProperty\("--stop-h", `\$\{view\.querySelector\("\.stop"\)\?\.offsetHeight \?\? 0\}px`\)/);
  assert.match(stk, /root\.setProperty\("--slot-h", `\$\{view\.querySelector\("#mtgslot"\)\?\.offsetHeight \?\? 0\}px`\)/);
  assert.match(stk, /root\.setProperty\("--dh-h", `\$\{view\.querySelector\("\.cal\.wk \.week \.dh"\)\?\.offsetHeight \?\? 0\}px`\)/);
  assert.ok(css.includes("#view .stop{position:sticky;top:var(--hh,0px);z-index:9;"));
  assert.ok(css.includes("#view #mtgslot:not(:empty){position:sticky;top:calc(var(--hh,0px) + var(--stop-h,0px));z-index:9;max-height:max(120px,calc(55vh - var(--hh,0px) - var(--stop-h,0px)));overflow-y:auto;"), "入力欄は、積んだ高さが画面の 55% を超えないよう、欄の中でスクロールする。週表示の日付の見出し・期限の行は、カレンダーの枠の中に固定するので、引かない");
  assert.ok(css.includes("#view .cal.wk .week .dh{top:0}"), "日付の見出しは、カレンダーの枠の中の上端に固定する");
  assert.ok(css.includes("#view .cal.wk .week:first-child>div:first-child{position:sticky;top:0;"));
  assert.ok(css.includes("@media (max-width:640px){#view .cal.wk{overflow-x:auto}}"));
  assert.ok(!/\n\.cal\.wk \.week:first-child/.test(css) && !css.includes("@media (max-width:640px){.cal.wk{"), "#view の外の規則として残さない");
});

test("受入 28・theme.css: 週表示のカレンダーの枠（.cal.wk）は、縦の高さの上限（画面の高さから固定の段を引いた値の約半分。下限 240px）で、中で縦にスクロールする（横は隠す。640px 以下は横スクロール）", () => {
  assert.ok(css.includes("#view .cal.wk{max-height:max(240px,calc((100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px)) / 2));overflow-y:auto}"));
  assert.ok(css.includes(".cal.wk{overflow-x:hidden}") && !css.includes(".cal.wk{overflow-x:clip}"), "clip は縦の auto と組み合わせると hidden になる。明示する");
});

test("app.js: stackBottom は --hh・--stop-h・--slot-h の和（固定の段の下端）。週表示の日付の見出し・期限の行（--dh-h・--due-h）は、カレンダーの枠の中に固定するので、足さない", () => {
  const fn = fnSource("stackBottom");
  for (const k of ["--hh", "--stop-h", "--slot-h"]) assert.ok(fn.includes(`"${k}"`), k);
  for (const k of ["--dh-h", "--due-h"]) assert.ok(!fn.includes(`"${k}"`), k);
});

test("受入 28: render は、週表示のカレンダーの枠の scrollTop を、描き直しの前に控えて、描き直しのあとに戻す（ブロックを動かしても位置が戻らない）", () => {
  const r = fnSource("render");
  const save = r.indexOf('const wkTop = view.querySelector(".cal.wk")?.scrollTop;'), draw = r.indexOf("const html = renderBody();"), back = r.indexOf("if (wk && wkTop != null) wk.scrollTop = wkTop;"), morn = r.indexOf("scrollToMorning();");
  assert.ok(save > 0 && draw > save && back > draw && morn > back, `${save} ${draw} ${back} ${morn}`);
});

test("受入 28: S.wkDay は、描き直しのたびに、見ている週（S.sdate の週）の中にあるかを見て、無い・週の外なら、今日（週に今日が無ければ月曜）に選び直す。scheduleOpts で渡す。clearSel・moveSdate・reloadFile では消さない", () => {
  const r = fnSource("render");
  assert.ok(r.includes("if (!S.wkDay || mondayOf(S.wkDay) !== calWeek) S.wkDay = mondayOf(clock().date) === calWeek ? clock().date : calWeek;"), r);
  assert.ok(r.indexOf("S.wkDay = mondayOf") < r.indexOf("const html = renderBody();"));
  assert.match(lineOf("const scheduleOpts = "), /wkDay: S\.wkDay/);
  for (const f of ["moveSdate", "reloadFile"]) assert.ok(!fnSource(f).includes("wkDay"), f);
  assert.ok(!lineOf("const clearSel = ").includes("wkDay") && !lineOf("const closePanes = ").includes("wkDay"));
});

test("受入 28: 週表示で日を選ぶ（pickWkDay）と、選んだ日が変わったときだけ欄・確認を閉じて true。日表示へは切り替えず、描き直しは呼び手。行の強調（S.highlight・focusBlock）は持たない", () => {
  const f = fnSource("pickWkDay");
  assert.match(f, /if \(day === S\.wkDay\) return false;/);
  assert.match(f, /S\.wkDay = day; closePanes\(\);/);
  assert.ok(!/S\.sview = |render\(/.test(f), f);
  for (const k of ["focusBlock", "S.highlight", "HIGHLIGHT_MS", "data-focus"]) assert.ok(!src.includes(k), k);
});

test("theme.css: 日表示の右の列（900px 以下で積むとき）の行は、ページの固定の段の下端に合わせて移る（scroll-margin-top）。週表示の「選んだ日の予定」の欄には付けない（欄へ移る動きは無い）", () => {
  assert.ok(css.includes("#view .dayright .tdlist>li{scroll-margin-top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + 8px);scroll-margin-bottom:64px}"), "下端の帯（約 52px）にも隠れない");
  assert.ok(!/#view \.wkplan[,{]/.test(css.replace(/#view \.wkplan\{margin-top/, "")), "欄の scroll-margin は無い");
  assert.ok(!css.includes("#view .wkplan .tdlist>li"), "欄の中の行には付けない（欄の中のスクロールでも、固定の段の高さだけ離れてしまう）");
});

test("theme.css・app.js: 週表示の「選んだ日の予定」は、高さの上限もスクロールも持たず（行が欄の中で隠れない）、畳むとカレンダーの枠が広がる。開閉は S.wkPlanOff に控えて、描き直さない", () => {
  assert.ok(css.includes("#view .wkplan{margin-top:12px}"), "上限・flex を持たない");
  assert.ok(!/#view \.wkplan[^{]*\{[^}]*(max-height|overflow)/.test(css), "欄は、高さの上限もスクロールも持たない");
  assert.ok(css.includes("#view:has(.wkplan:not([open])) .cal.wk{max-height:max(240px,calc(100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px) - 170px))}"), "畳んだら、カレンダーの枠を、ほぼ 1 画面の高さまで広げる");
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  assert.ok(src.includes('if (el.matches("details[data-wkfold]")) { S.wkPlanOff = !el.open; return; }'), "toggle で控える（描き直さない）");
  assert.ok(src.includes("wkPlanOff: S.wkPlanOff") && !fnSource("render").includes(".wkplan>.tdlist"), "描画へ渡す。一覧の scrollTop は控えない");
});

test("sticky.js・theme.css・app.js: 週表示の期限の行は、日付の見出しの下（--dh-h）に固定し、高さを --due-h に測る。開いたセルは高さの上限で、中でスクロールする。開閉（data-sdue）は showDue を反転して保存する", () => {
  assert.match(stk, /root\.setProperty\("--due-h", `\$\{view\.querySelector\("\.cal\.wk \.week \.duehd"\)\?\.offsetHeight \?\? 0\}px`\)/);
  assert.ok(css.includes("#view .cal.wk .week>.duehd,#view .cal.wk .week>.duecell,#view .cal.wk .week>.dueoff{position:sticky;top:var(--dh-h,0px);z-index:7;"), "カレンダーの枠の中で、日付の見出しのすぐ下");
  assert.match(css, /#view \.cal\.wk \.week>\.duecell\{max-height:96px;overflow-y:auto/);
  assert.ok(src.includes('if (q("[data-sdue]")) { togglePref("showDue"); return; }'));
  assert.ok(src.includes("showDue: S.prefs.showDue"), "scheduleOpts に渡す");
});

test("app.js: スケジュールの描き直しでは、カレンダー（#calslot）の画面上の位置を保つ（入力欄が開いて上に高さが足されても、押した枠が動かない）", () => {
  const r = fnSource("render");
  assert.match(r, /const calTop = S\.screen === "schedule" \? view\.querySelector\("#calslot"\)\?\.getBoundingClientRect\(\)\.top : null;/);
  assert.match(r, /else if \(calTop != null && S\.screen === "schedule"\)/, "08:00 へ動かすとき（morning）以外");
});


test("app.js: 書式（filebar の行の renderBar、keydown の閉じ）", () => {
  assert.ok(!src.includes('` : "";  renderBar();') && !src.includes("return; }});"));
});

test("app.js: 一括の「実績にする」（data-confirmall）は持たない。setStatus は実行中の枠を扱わない", () => {
  const fn = fnSource("setStatus");
  assert.ok(!fn.includes("stopRunningIfClosed") && !fn.includes("実行中"), fn);
  assert.ok(!src.includes("data-confirmall"));
});

test("app.js: 今日の未確認のまとめての実績: data-bulkact は確認を開くだけ（データを変えない）。data-bulkactok だけが、1 回の apply で confirmSlotsAsPlanned を通す。やめる・clearSel・スケジュール以外の画面で閉じる", () => {
  const open = src.slice(src.indexOf('if (q("[data-bulkact]"))'), src.indexOf('if (q("[data-bulkact]"))') + 200);
  assert.match(open, /S\.bulkAct = bulkActTargets\(S\.data, now\)\.targets\.map\(\(x\) => x\.id\); render\(\); return;/, "開くとき、一覧に出す枠の ID を持つ");
  assert.ok(!open.includes("apply("), "ボタンを押しただけでは、データを変えない");
  const ok = src.slice(src.indexOf("const bk = q(\"[data-bulkactok]\")"), src.indexOf("const bk = q(\"[data-bulkactok]\")") + 900);
  assert.match(ok, /Array\.isArray\(S\.bulkAct\) \? S\.bulkAct : \[\]/, "対象は、確認を開いたときに一覧に出した枠");
  assert.ok(!ok.includes("bulkActTargets("), "実行の時点で対象を決め直さない");
  assert.match(ok, /apply\(\(d\) => \{ r = confirmSlotsAsPlanned\(d, ids, now\); return r\.data; \}/, "1 回の apply");
  assert.match(src, /q\("\[data-bulkactno\]"\)\) \{ S\.bulkAct = false; render\(\); return; \}/);
  assert.match(src, /const clearSel = \(\) => \{[^\n]*S\.bulkAct = false;/);
  assert.match(src, /S\.bulkAct && S\.screen !== "schedule"\) S\.bulkAct = false/);
  assert.match(src, /bulkAct: S\.bulkAct/, "スケジュールの描画へ渡す");
});

test("app.js: 文字・状態の絞り込み（S.tq・S.tstatus）は、メモリだけに持ち（保存しない）、欄の change で更新して描き直す。解除（data-tclear）で両方空にする。フォーカスは欄ごとに戻す", () => {
  assert.match(src, /tq: "", tstatus: ""/);
  assert.match(src, /el\.dataset\.tq !== undefined\) \{ S\.tq = el\.value; render\(\); return; \}/);
  assert.match(src, /el\.dataset\.tstatus !== undefined\) \{ S\.tstatus = el\.value; render\(\); return; \}/);
  assert.match(src, /q\("\[data-tclear\]"\)\) \{ S\.tq = ""; S\.tstatus = ""; render\(\); return; \}/);
  assert.match(src, /q: S\.tq, status: S\.tstatus/, "描画へ渡す");
  assert.match(src, /d\.tq !== undefined\) return "\[data-tq\]"/);
  assert.match(src, /d\.tstatus !== undefined\) return "\[data-tstatus\]"/);
  assert.doesNotMatch(src, /savePrefs\([^)]*tq|localStorage[^\n]*tq/, "保存しない");
});


test("theme.css: いまのブロックは「いま」の文字だけ（赤い外枠を持たない）。現在時刻の線は 1 つの見た目（.nowline.off などの違いを持たない）で、クリックを通す", () => {
  assert.ok(!/\.blk\.now\{[^}]*box-shadow/.test(css), "外枠（box-shadow）を持たない");
  assert.ok(css.includes(".blk .nw{color:var(--bad);font-weight:700"));
  assert.ok(!/\.nowline\.[\w-]+/.test(css), "線の見た目の違い（.nowline.off など）を持たない");
  assert.ok(/\.nowline\{[^}]*border-top:2px solid var\(--bad\)[^}]*pointer-events:none/.test(css), "2px の --bad。pointer-events:none");
});

test("theme.css: プロジェクトの稼働の札（.mono.hrs）の塗りは、週表示の時刻の列（.week .hrs）に効かない。使わなくなった今日のタスクのボタンの箱（.rank .bb）の規則は持たない", () => {
  assert.ok(css.includes(".mono.hrs{background:var(--accent-soft);"));
  assert.ok(!/(^|\n)\.hrs\{/.test(css), "素の .hrs に塗りを付けない");
  assert.ok(!css.includes(".rank .bb") && !css.includes(".rank.tl .bb"));
});

test("app.js: スケジュールから届く通知（実績の保存・状態の変更・待ち先・タスクの削除・定例の次回）は、タスクの ID でなく件名で言う", () => {
  for (const bad of ["${r.taskId} の ${s.start}", "${id} の状態を ${status}", "${id} を Waiting にしました", "${id} を削除しました", "次回 ${sp.id}"]) assert.ok(!src.includes(bad), bad);
  assert.ok(src.includes("taskTitle("), "件名を引く");
});

test("theme.css: スケジュールも、ガント・リストと同じく、ページの先頭で、固定の段（操作の行 .stop・入力欄・日付の見出し・右の列）が固定したときと同じ位置にある（ヘッダーとの間を詰め、カードの上の余白は .stop の中に持たせる）", () => {
  for (const rule of [
    ".wrap:has(.ptool),.wrap:has(.stop){gap:0}",
    "#view section.panel:has(> .gtop),#view section.panel:has(> .pstick),#view section.panel:has(> .stop){padding-top:0}",
    "#view section.panel > .stop{padding-top:16px}",
  ]) assert.ok(css.includes(rule), rule);
});

test("app.js: render は、画面を描けない例外（不正な日付など）で固まらず、理由とバナーを出す", () => {
  const body = src.slice(src.indexOf("function render()"), src.indexOf("function focusSelector"));
  assert.match(body, /try \{\s*const html = renderBody\(\);[\s\S]*?\} catch \(e\) \{[\s\S]*?画面を描けません[\s\S]*?refreshBanner\(\)/);
});


test("右の列: renderBody はスケジュール画面を scheduleOpts（右の列の状態を side で渡す）で描く。build の MODULES は todo.js が schedule.js の前（schedule.js が todo.js の部品で右の列を描く）", () => {
  assert.ok(src.includes("S.screen = b.id.slice(4)"), "タブのクリックで S.screen が変わる");
  const body = src.slice(src.indexOf("function renderBody()"), src.indexOf("function placeTaskPop"));
  assert.ok(body.includes("return renderSchedule(S.data, today, scheduleOpts());"), body);
  const build = readFileSync(new URL("../plugins/project-lens/tools/build.js", import.meta.url), "utf8");
  assert.ok(build.indexOf('"src/ui/views/todo.js"') < build.indexOf('"src/ui/views/schedule.js"'));
});

test("右の列: 古い ToDo の状態・ハンドラ・関数は無い", () => {
  for (const s of ["todoDay", "tdAct", "tdAskDel", "renderTodayTodos", "setTodoDay", "submitTodoInput", "deleteTodoNow", "data-tdnew", "data-tdday", "data-tdassign", "data-tdcarry", "data-tddel", "data-tdactsave", "dataset.tdone", "dataset.tdtitle", "dataset.tdcktoggle", "dataset.ta ", "addTodo(", "assignToDay(", "carryTodo(", "deleteTodo(", "ToDo）"]) assert.ok(!src.includes(s), s);
  assert.ok(src.includes('for (const k of ["tp", "ch"])'), "入力中の欄（読み直しで描き直さない・フォーカスを保つ）");
});

test("右の列: 状態（S.todoWeek）。週の移動で、今日へ・催促の欄を閉じる", () => {
  assert.match(src, /todoWeek: mondayOf\(clock\(\)\.date\), tdPlan: null/);
  assert.match(src, /function moveTodoWeek\(week\) \{[^}]*S\.tdPlan = null; S\.tdChase = null;/);
});

test("右の列: 編集（data-gedit）は、ガントと同じ窓（openTaskPop）を開く。窓の削除は 2 度押し（armDel）。窓は、読み直しで対象が消えたら閉じる", () => {
  assert.ok(!src.includes("data-tdedit"), "行の下の編集欄の処理は無い");
  assert.match(src, /const ge = q\("\[data-gedit\]"\) \?\? [^\n]*\n\s*if \(ge\) \{[^\n]*openTaskPop\(ge\.dataset\.gedit,/);
  assert.ok(!src.includes("askDel") && !src.includes("data-tpopdelno") && !src.includes("data-delyes") && !src.includes("data-pdelyes"), "削除の確認の状態・ボタンの処理は無い（2 度押しに一本化）");
  assert.ok(src.includes("S.tpop && !S.data.tasks.some((t) => t.id === S.tpop.id)"), "対象が消えたら窓も閉じる");
  assert.ok(/tpop: S\.tpop/.test(src.slice(src.indexOf("const scheduleOpts"), src.indexOf("const scheduleOpts") + 600)), "スケジュールにも窓の状態を渡す");
});

test("タスクの枠を押すと、件名を押したときと同じ編集の窓が開く（週表示・日表示）。ボタン・つまみ・ドラッグとつまみの直後では開かない", () => {
  const i = src.indexOf("const pk = blockPressKind(q);"), blk = src.slice(i, src.indexOf("if (ge) {", i));
  assert.ok(i > 0, "押下の種類を先に求める");
  assert.ok(blk.includes('const press = S.screen === "schedule" && Date.now() >= noBlockClickUntil && (pk === null || pk === "drag");'), "ボタン（button）・つまみ（rz）・ドラッグとつまみの直後は除く");
  assert.ok(blk.includes('const ge = q("[data-gedit]") ?? (press ? q(".blk")?.querySelector("[data-gedit]") : null);'), "押した枠の件名（data-gedit）と同じ開き方。表示（週・日）で分けない");
  assert.ok(!blk.includes('S.sview === "day"'), "日表示だけに限らない");
});

test("受入 28: 週表示で、カレンダーの列（ブロック・列の空いた所）を押すと、その列の日を選ぶ。タスクの枠は、続けて編集の窓も開く（選ぶのは窓を開くより先）。ボタン・つまみ・ドラッグの直後は選ばない", () => {
  const i = src.indexOf("const pk = blockPressKind(q);"), blk = src.slice(i, src.indexOf("if (ge) {", i));
  assert.ok(blk.includes('const wcol = press && S.sview === "week" ? q(".cal.wk .col[data-date]") : null;'), blk);
  assert.ok(blk.includes("const daySel = !!wcol && pickWkDay(wcol.dataset.date);"), blk);
  assert.ok(blk.indexOf("pickWkDay(") < blk.indexOf("const ge = "), "日を選んでから、窓を開く");
  assert.ok(src.includes("let cleared = daySel;"), "会議のブロック・列の空いた所は、最後の描き直しで選んだ日を出す");
});

test("theme.css: 週表示の枠・会議の件名は 1 行で「…」（列が細くなっても縦に崩れない）。30 分未満の枠のつまみは、日表示の 15 分の枠と同じ 4px で、掴みの線を出さない", () => {
  assert.ok(css.includes("#view .cal.wk .blk{white-space:nowrap;text-overflow:ellipsis}"));
  assert.ok(css.includes("#view .cal.wk .blk:not(.short) .tm{overflow:hidden;text-overflow:ellipsis}"), "時刻の行（ブロックの行）も「…」");
  assert.ok(css.includes("#view .cal.wk .blk.short .rz{height:4px}") && css.includes("#view .sday .blk.tl-s15 .rz{height:4px}"), "週表示・日表示で同じ 4px");
  assert.ok(css.includes("#view .cal.wk .blk.short .rz::after{display:none}"));
});

test("受入 28: 週表示の日付の見出し（data-day）は、押すとその日を選び、ダブルクリック（2 回目の click）・Shift+Enter で、その日の日表示", () => {
  const line = src.split("\n").find((l) => l.includes('q("[data-day]")')) ?? "";
  assert.ok(line.includes('if (e.detail >= 2) { S.sview = "day"; moveSdate(dy0.dataset.day); } else { pickWkDay(dy0.dataset.day); render(); }'), line);
  const k = src.slice(src.indexOf("/* ---------- キーボード ---------- */"));
  assert.match(k, /const dh = e\.key === "Enter" && e\.shiftKey && !imeActive\(e\) \? e\.target\.closest\?\.\("\[data-day\]"\) : null;/);
  assert.match(k, /e\.preventDefault\(\);\r?\n  S\.sview = "day"; moveSdate\(dh\.dataset\.day\);/, "Shift+Enter は click（選ぶ）にしない");
});

test("稼働タブ: 気づきの処理は無く、フォーカス・打ちかけの保護は画面によらない", () => {
  assert.ok(!src.includes("気づきを保存"));
  const fs = src.slice(src.indexOf("function focusSelector("), src.indexOf("/** カレンダー部分だけを描き直す"));
  assert.ok(fs.length > 0 && !fs.includes('"tdnote"'));
  const ed = src.slice(src.indexOf("function isEditing("), src.indexOf("function isEditing(") + 400);
  assert.ok(ed.includes('el.tagName === "TEXTAREA"') && !ed.includes("S.screen"), "打ちかけの textarea は画面によらず守る");
  assert.ok(src.includes('if (S.screen === "workload") return renderWorkload(S.data, today, { period: S.wperiod, date: S.wdate, now: clock(), wl: S.wlEdit });'), "稼働は表示中の日（S.wdate）を渡す");
});

test("枠の削除: 作業枠は選べないので、Delete・Backspace キーでは消さない（選んでいる会議にだけ、消せない理由を通知する）。「予定変更」の欄の「この枠を削除」（data-delsess）は、確認を出さず、すぐ removeSession で消す", () => {
  assert.ok(!src.includes("deleteSelected") && !src.includes("data-delsel]"), "キーの削除の関数・操作の行の削除ボタンは無い");
  assert.ok(!src.includes('e.key === "Delete"'), "Delete・Backspace の処理は無い（会議の選択も廃止した）");
  assert.match(src, /function removeSelectedSession\(s\) \{\s*apply\(\(d\) => removeSession\(d, s\.id\)/);
  assert.match(src, /枠（実績つき）/);
  const a = src.indexOf('const dss = q("[data-delsess]")'), h = src.slice(a, src.indexOf("\n", src.indexOf("\n", a) + 1));
  assert.ok(a > 0, "ハンドラ");
  assert.match(h, /allSessions\(S\.data\)\.find\(\(x\) => x\.id === dss\.dataset\.delsess\); if \(s\) removeSelectedSession\(s\); else render\(\); return;/);
  assert.ok(!h.includes("openOnly") && !h.includes("S.ask"), h);
});

test("「この枠を削除」の確認の状態と結線は、app.js・todo.js に残っていない", () => {
  const todo = readFileSync(new URL("../plugins/project-lens/src/ui/views/todo.js", import.meta.url), "utf8");
  for (const f of [src, todo]) for (const k of ["askDelSess", "delsessask", "delsessok", "delsessno", "PANE_OF", "この枠だけ削除します", "候補へ戻ります"]) assert.ok(!f.includes(k), k);
  assert.ok(!todo.includes("askDel"), "retimeForm と右の列の ctx に askDel は無い");
});


test("app.js: タスク追加の保存の成功は、窓を閉じるか続けるかだけ（画面は移さない）。スケジュール画面へ下書きを渡さない", () => {
  const s = fnSource("submitTaskAdd");
  assert.ok(!/S\.screen = /.test(s.slice(0, s.indexOf("toast("))), "保存は画面を移さない");
  assert.doesNotMatch(src, /const scheduleOpts = \(\) => \(\{[^\n]*urgentDraft/);
});

test("右の列: 今日へ（data-tdplan）は S.tdPlan を開き（planDefault の初期値）、ほかの欄を外す", () => {
  assert.match(src, /todoWeek: mondayOf\(clock\(\)\.date\), tdPlan: null/);
  const i = src.indexOf('const tdp = q("[data-tdplan]")'), h = src.slice(i, src.indexOf("return; }", i));
  assert.ok(i > 0, "ハンドラ");
  assert.match(h, /if \(S\.tdPlan\?\.key === id\) \{ S\.tdPlan = null; S\.focusSel = null; render\(\); \} else openPlan\(id\);/, "同じ行をもう一度押すと閉じる");
  const j = src.indexOf("function openPlan(id)"), a = src.slice(j, src.indexOf("\n}", j));
  assert.ok(j > 0, "開く処理（ボタンとドロップで共通）");
  assert.ok(a.includes("planDefault(clock(), S.sdate)") && a.includes("key: id"), a);
  assert.ok(a.includes('openOnly("tdPlan", '), "催促・予定変更など、ほかの欄を閉じる（openOnly）");
  assert.ok(a.includes(`S.focusSel = '[data-tp="start"]';`) && a.includes("render();"), a);
  assert.match(src, /q\("\[data-tdplancancel\]"\)\) \{ S\.tdPlan = null; render\(\); return; \}/);
});

test("右の列: 今日に入れる（data-tdplansave）は、先に S.tdPlan へ写してから addSession を apply する。成功のときだけ S.tdPlan を外して通知する", () => {
  const i = src.indexOf('const tps = q("[data-tdplansave]")'), a = src.slice(i, src.indexOf('q("[data-tdplancancel]")', i));
  assert.ok(i > 0, "ハンドラ");
  const w = a.indexOf("S.tdPlan = tdPlanDraft("), ap = a.indexOf("addSession(d, id, { date: S.sdate, start, end })");
  assert.ok(w > 0 && ap > w, "写すのが先");
  assert.match(a, /const \{ start, end \} = tf, title = taskTitle\(id\);/);
  assert.match(a, /if \(apply\(\(d\) => \{ r = addSession\(d, id, \{ date: S\.sdate, start, end \}\); if \(r\.error\) throw new Error\(r\.error\); return r\.data; \}, null, \{ quiet: true \}\)\) \{\s*S\.tdPlan = null; render\(\);/);
  assert.equal(a.split("S.tdPlan = null").length, 2, "外すのは成功のときだけ");
  assert.ok(a.includes("を今日の ${start}–${end} に入れました") && a.includes("r.warning ? `（${r.warning}）`"), a);
  assert.match(src, /function tdPlanDraft\(form, key\) \{[^]*?return \{ key, start: f\("start"\), minutes: parseLength\(f\("len"\)\) \?\? [^\n]*\};/);
});

test("右の列: S.tdPlan は clearSel・週の移動・render() の検証（タスクが無い）で外す。欄の change は S.tdPlan へ写す。フォーカスを保つ欄に tp", () => {
  assert.match(src, /const closePanes = \(\) => \{[^\n]*S\.tdPlan = null;/);
  assert.match(src, /function moveTodoWeek\(week\) \{[^}]*S\.tdPlan = null;/);
  assert.ok(src.includes("if (S.tdPlan && !S.data?.tasks.some((t) => t.id === S.tdPlan.key)) S.tdPlan = null;"));
  assert.ok(src.includes('if (el.dataset.tp !== undefined) {') && /key && key === S\.tdPlan\?\.key\) S\.tdPlan = tdPlanDraft\(form, key\)/.test(src));
  assert.ok(src.includes('for (const k of ["tp", "ch"])'));
});

test("app.js: 「＋ 追加」の窓を開く項目（data-addpop）はヘッダーにだけある（画面の中のボタンとそのハンドラは無い）", () => {
  const v = src.slice(src.indexOf('view.addEventListener("click"'), src.indexOf("/** 右の列の候補の週を動かす"));
  assert.ok(!v.includes("data-addpop"), "画面の中のハンドラは無い");
});

test("チェックの警告: 「未完了のまま」の選択肢（ckkeep）は無い。data-ckall だけが checkAll を立てる", () => {
  assert.ok(!src.includes("ckkeep"));
  const i = src.indexOf('q("[data-ckall]")'), a = src.slice(i, i + 500);
  assert.ok(i > 0 && a.includes("checkAll: true") && a.includes("setStatus(pd.id, pd.status, [], true)"), a);
});

// ヘッダーの札（読み込み中のファイル）。詳細の開閉は S.fileInfo で持ち、描き直しでも閉じない
test("app.js: filebar は renderFileChips で札を描き、「別の共有ファイル」の直書きは無い", () => {
  const line = src.split(/\r?\n/).find((l) => l.includes('$("filebar").innerHTML'));
  assert.ok(line, "filebar の描画行");
  assert.match(line, /renderFileChips\(S\.data, fileInfo\(\), S\.fileInfo\)/);
  assert.ok(!line.includes("別の共有ファイル") && !line.includes("別の個人ファイル"));
  assert.ok(!/data-open="(shared|personal)"[^>]*>別の/.test(line));
  const fn = src.slice(src.indexOf("function fileInfo()"), src.indexOf("function closeFileInfo"));
  assert.match(fn, /picker = typeof window\.showOpenFilePicker === "function"/);
  assert.match(fn, /writable: picker && /);
});

test("app.js: data-fileinfo のクリックで S.fileInfo を開閉する（同じ札なら閉じる）", () => {
  const m = src.match(/closest\("\[data-fileinfo\]"\)[^\n]*\n?[^\n]*/);
  assert.ok(m, "ハンドラ");
  assert.match(m[0], /S\.fileInfo = S\.fileInfo === [^;]+\? null :/);
});

test("app.js: Escape・画面の移動・data-open（ファイルを選ぶ）で S.fileInfo を閉じる", () => {
  const esc = src.slice(src.indexOf("/* ---------- キーボード"));
  assert.match(esc.slice(0, 900), /Escape" && S\.fileInfo\) \{ closeFileInfo\(\); return; \}/, "札の詳細を閉じたら return する（下書きを消す clearSel へ続けない）");
  const nav = src.slice(src.indexOf('document.querySelector("nav").addEventListener'), src.indexOf("function openAddPop"));
  assert.match(nav, /closeFileInfo\(\)/);
  const bar = src.slice(src.indexOf('$("filebar").addEventListener'), src.indexOf('$("banner").addEventListener'));
  assert.match(bar, /const pick = e\.target\.closest\("\[data-open\]"\);\s*\n\s*if \(pick\) \{[\s\S]*?closeFileInfo\(\); openFile/);
  assert.ok(bar.indexOf("mayDiscardUnsaved") < bar.indexOf("closeFileInfo(); openFile"), "保存に失敗しているときの警告は、札の詳細を閉じる前に出す（閉じると、押し直せない）");
});

test("app.js: 保存できていない変更を捨てる操作（更新・ファイルの選び直し）は、失敗の回（sync.episode）ごとに警告から始める。ファイルを開いたら、前の確認を持ち越さない", () => {
  const fn = src.slice(src.indexOf("async function mayDiscardUnsaved"), src.indexOf('$("filebar").addEventListener'));
  assert.match(fn, /S\.confirmEpisode === sync\.episode/);
  assert.match(fn, /S\.confirmEpisode = sync\.episode;\s*\n\s*toast\(/);
  const bar = src.slice(src.indexOf('$("filebar").addEventListener'), src.indexOf('$("banner").addEventListener'));
  assert.equal((bar.match(/mayDiscardUnsaved\(/g) ?? []).length, 2, "「更新」と、札からの選び直しの両方");
  const loaded = src.slice(src.indexOf("function loaded(data)"), src.indexOf("async function openFile"));
  assert.match(loaded, /S\.pendingDone = S\.pendingWait = null/);
  assert.match(loaded, /S\.tdPlan = S\.tdChase = S\.rtOpen = S\.actFix = S\.mtgSet = S\.askSwitch = null/);
});

test("app.js: 外を押したら閉じる。詳細の中・札は外として扱わず、閉じても描き直さない（打ちかけの入力を消さない）", () => {
  const cap = src.slice(src.indexOf('document.addEventListener("click", (e) => {') + 0, src.indexOf('view.addEventListener("click"'));
  assert.ok(cap.length > 0);
  assert.match(cap, /S\.fileInfo && !e\.target\.closest\("\.fileinfo,\[data-fileinfo\]"\)\) closeFileInfo\(\)/);
  const fn = src.slice(src.indexOf("function closeFileInfo"), src.indexOf("function closeFileInfo") + 300);
  assert.ok(!fn.includes("render()"));
});

test("theme.css: ファイル情報の詳細は .filebar を基準に絶対配置し、位置と幅は placeFileInfo が決める", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.match(css, /.filebar{[^}]*position:relative/);
  assert.match(css, /.filechip{position:static/);
  const info = css.match(/.fileinfo{[^}]*}/);
  assert.ok(info, ".fileinfo の規則");
  assert.match(info[0], /position:absolute;left:0;top:100%/);
  assert.match(info[0], /width:360px/);
  assert.doesNotMatch(info[0], /right:0|100vw/);
});

test("theme.css: 催促の組は、黄色の背景と枠・黄色の見出し・白い行（画面案どおり）。「催促した」は主ボタン", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.match(css, /\.tdchase\{border-color:var\(--warn\);background:var\(--warn-soft\)\}/);
  assert.match(css, /\.tdchase h2\{color:var\(--warn\)\}/);
  assert.match(css, /\.tdchase \.tdlist>li\{background:var\(--surface\);border-color:var\(--warn\)\}/);
  const todo = readFileSync(new URL("../plugins/project-lens/src/ui/views/todo.js", import.meta.url), "utf8");
  assert.ok(todo.includes("<button class=\"btn primary\" data-chasedone="), "「催促した」は主ボタン");
});

test("右の列: 催促（data-chasedone・data-chaseedit）は S.tdChase を開き、S.tdPlan を外す。逆に、ほかを開くと S.tdChase を外す", () => {
  assert.match(src, /tdPlan: null, tdChase: null/);
  const i = src.indexOf("function openChase("), a = src.slice(i, src.indexOf("\n}", i));
  assert.ok(i > 0, "開く処理");
  assert.ok(a.includes('openOnly("tdChase", {'));
  assert.match(src, /q\("\[data-chasedone\]"\)/);
  assert.match(src, /q\("\[data-chaseedit\]"\)/);
  assert.match(src, /const chd = q\("\[data-chasedone\]"\), che = q\("\[data-chaseedit\]"\);[^]*?mode = chd \? "done" : "edit"[^]*?else openChase\(id, mode\)/);
  const j = src.indexOf("function openPlan(id)"); assert.ok(src.slice(j, src.indexOf("\n}", j)).includes('openOnly("tdPlan"'), "今日へ");
  assert.ok(fnSource("openAddPop").includes("clearSel();"), "窓を開くときは clearSel で外す");
  assert.match(src, /side: \{ week: S\.todoWeek, plan: S\.tdPlan, chase: S\.tdChase,/, "右の列に渡す");
});

test("右の列: 催促の保存（data-chasesave）は、先に S.tdChase へ写してから apply する。待ち先が空なら throw。成功のときだけ外す", () => {
  const i = src.indexOf('const chs = q("[data-chasesave]")'), a = src.slice(i, src.indexOf('q("[data-chasecancel]")', i));
  assert.ok(i > 0, "ハンドラ");
  const w = a.indexOf("S.tdChase = tdChaseDraft("), ap = a.indexOf("apply(");
  assert.ok(w > 0 && ap > w, "写すのが先");
  assert.ok(a.includes("markChased(d, id,") && a.includes("updateTask(d, id, { waitingOn:"), a);
  assert.ok(/mode === "edit" && firstBad\([^\n]*"待ち先", !!party\.trim\(\)/.test(a) && a.indexOf("firstBad(") < ap, "空は apply の前に、欄の名前つきで断る");
  assert.match(a, /\)\) \{\s*S\.tdChase = null; render\(\);/);
  assert.equal(a.split("S.tdChase = null").length, 2, "外すのは成功のときだけ");
  assert.match(src, /function tdChaseDraft\(form, key, mode\) \{[^]*?return \{ key, mode, days:/);
  assert.match(src, /q\("\[data-chasecancel\]"\)\) \{ S\.tdChase = null; render\(\); return; \}/);
});

test("右の列: S.tdChase は clearSel・週の移動・render() の検証（催促の対象でなくなった）で外す。欄の change は S.tdChase へ写す。フォーカスを保つ欄に ch", () => {
  assert.match(src, /const closePanes = \(\) => \{[^\n]*S\.tdChase = null;/);
  assert.match(src, /function moveTodoWeek\(week\) \{[^}]*S\.tdChase = null;/);
  assert.ok(src.includes("if (S.tdChase && !chaseTasks(S.data, clock().date).some((r) => r.task.id === S.tdChase.key)) S.tdChase = null;"));
  assert.ok(src.includes("if (el.dataset.ch !== undefined) {") && /key === S\.tdChase\?\.key\) S\.tdChase = tdChaseDraft\(form, key, S\.tdChase\.mode\)/.test(src));
  assert.ok(src.includes('for (const k of ["tp", "ch"])'));
});

test("重要の廃止: src に important・isImportantMark・重要の印の class（imp-high・imp-key・imp・impt）が残っていない", () => {
  const dir = new URL("../plugins/project-lens/src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter((f) => /\.(js|css|html)$/.test(f));
  assert.ok(files.length > 10);
  for (const f of files) {
    const text = readFileSync(new URL(f.replaceAll("\\", "/"), dir), "utf8").replaceAll("!important", "").replace("({ important: _, ...t })", "").replace("重要（important）", ""); // 読み込みで捨てる 1 か所（core/split.js の mergeData）と、その説明は除く
    assert.doesNotMatch(text, /\bimportant\b|isImportantMark|imp-high|imp-key|\.imp\b|\bimpt\b|"imp"|" imp"/, f);
  }
});

test("theme.css: 色は青緑（--accent）・琥珀（--warn）・赤（--bad）の 3 色相と灰。緑・橙・紫の変数（--ok・--pre・--next・--free・--imp・--imp-soft）は持たない。ライト・ダーク（OS）・ダーク（指定）の 3 か所は、同じ名前の変数を定義する", () => {
  for (const v of ["--ok", "--pre", "--next", "--free", "--imp", "--imp-soft"]) assert.ok(!new RegExp(`${v}[:)]`).test(css), v);
  const names = (re) => [...css.match(re)[1].matchAll(/(--[a-z-]+):/g)].map((m) => m[1]).filter((n) => !n.startsWith("--f-")).sort().join(",");
  const light = names(/:root\{([^}]*)\}/);
  assert.equal(names(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/), light, "ダーク（OS）");
  assert.equal(names(/:root\[data-theme="dark"\]\{([^}]*)\}/), light, "ダーク（指定）");
});

test("theme.css: 選んだ日の予定・この週のタスク候補の行の色は、カレンダーに合わせる。期限超過の行は、背景は面の色（薄い赤を使わない）で、赤の札。この週のタスク候補の期限超過の行は、左の縦線・帯を持たない。期限の文字は赤にしない。記録済みの行（今日の分・実績のある会議）は、登録済みの行と同じグレー（面の色より強い）", () => {
  const rule = (sel) => css.split(/\r?\n/).find((l) => l.startsWith(`${sel}{`)) ?? "";
  const late = rule("#view .tdlist>li.late");
  assert.equal(late, "#view .tdlist>li.late{background:var(--surface)}", "両方の列で面の色。左の線は持たない");
  assert.ok(!/li\.late[^{]*\{[^}]*--bad-soft/.test(css), "期限超過の行に薄い赤を使わない");
  assert.ok(!/.tdweek[^{]*li[^{]*{[^}]*border-left/.test(css), "この週のタスク候補の行に左の縦線は無い");
  assert.ok(!/.tdweek[^{]*li[^{]*::before/.test(css), "この週のタスク候補の行に左の帯（::before）は無い");
  assert.ok(!/li\.late[^{]*\{[^}]*border-left:[^;}]*var\(--bad\)/.test(css), "期限超過の行の赤の左端は無い");
  assert.ok(!css.includes("li.late.part{background:color-mix"), "記録済みの期限超過の行も薄い赤にしない");
  assert.ok(css.indexOf("#view .tdlist>li:is(.regd,.part,.mtgrow.rec){background:var(--line-soft)}") > css.indexOf("#view .tdlist>li.late{"), "グレー（詳細度 1,3,1）は、期限超過の行の面の色（1,2,1）より後ろで強い");
  const due = rule("#view .duelate");
  assert.ok(due && !due.includes("var(--bad"), due);
  assert.equal(rule("#view .tdlist>li:is(.regd,.part,.mtgrow.rec)"), "#view .tdlist>li:is(.regd,.part,.mtgrow.rec){background:var(--line-soft)}", "期限超過の行（#view .tdlist>li.late）より詳細度が高く、背景はグレー");
  assert.equal(rule("#view .tdlist>li:is(.regd,.part,.mtgrow.rec) .td-title"), "#view .tdlist>li:is(.regd,.part,.mtgrow.rec) .td-title{color:var(--muted)}");
  assert.ok(!css.includes(".pill.tdone"), "「…の分は記録済み」の札は廃止（✓ のバッジ .regchk にした）");
});

test("app.js: 実績の入力欄に、タスクの select は無い", () => {
  assert.ok(!src.includes('el.dataset.ac === "task"'), "タスクの select は無い");
});

test("app.js: 枠の時刻を保存（data-retimesave）は、形を検査して欄の名前で通知し（描き直さず入力を残す）、retimeSession を 1 回の apply で保存する", () => {
  const i = src.indexOf('q("[data-retimesave]")');
  assert.ok(i > 0, "data-retimesave のハンドラ");
  const a = src.slice(i, src.indexOf('q("[data-delsess]")'));
  assert.ok(a.includes("isDate(date)") && a.includes('readTimeField(box, "rt")') && a.includes("showTfError(box, tf.error)") && a.includes("が空です") && a.includes("の形が正しくありません"), a);
  assert.ok(a.includes("retimeSession(d, sid, slot, now)") && a.includes("try { edit(S.data); } catch (e) { toast(e.message); return; }"), "先に試して、失敗なら描き直さない");
  assert.equal(a.match(/apply\(/g).length, 1);
});

test("app.js: 実績の開始時刻（data-ac=start）の change では、終了を動かさない（時刻の部品が、入力のたびに開始・長さ・終了を連動させる。ここで動かすと二重にずれる）", () => {
  const onChange = src.slice(src.indexOf("function onChange(el) {"), src.indexOf("function onChange(el) {") + 4000);
  assert.ok(!onChange.includes('el.dataset.ac === "start"'), "実績の欄の開始→終了の連動は、部品に任せる");
  assert.ok(!onChange.includes("followEndTime("), "開始→終了の連動も、部品に任せる");
});


test("右の列（完全版）: scheduleOpts は右の列の状態（S.todoWeek・S.tdPlan・S.tdChase など）と S.rtOpen を side で渡す。ガント・リストには右の列の設定を渡さない", () => {
  assert.match(src, /const scheduleOpts = \(\) => \(\{[^\n]*side: \{ week: S\.todoWeek, plan: S\.tdPlan, chase: S\.tdChase, retime: S\.rtOpen, actFix: S\.actFix,/);
  const body = src.slice(src.indexOf("function renderBody()"), src.indexOf("function placeTaskPop"));
  assert.ok(!body.includes("candidatesOpen") && !body.includes("showPrio"), "ガント・リストに右の列の設定は渡さない");
  assert.match(src, /tdChase: null, rtOpen: null, bulkAct: false/);
  assert.ok(!src.includes("candOpen") && !src.includes("data-candopen"));
});

test("右の列（完全版）: 「時刻を直す」（data-rtopen）は S.rtOpen を開け閉めし、ほかの入力欄を閉じる。保存の成功で閉じる。開いている枠が無くなる・スケジュール以外では閉じる", () => {
  const i = src.indexOf('const rto = q("[data-rtopen]")'), h = src.slice(i, src.indexOf("return; }", i));
  assert.ok(i > 0, "ハンドラ");
  assert.ok(h.includes('openOnly("rtOpen", S.rtOpen === id ? null : id);'), h);
  const j = src.indexOf('q("[data-retimesave]")'), a = src.slice(j, src.indexOf('q("[data-delsess]")'));
  assert.ok(a.includes("closeCard(); render();"), a);
  assert.match(src, /if \(S\.rtOpen && \(S\.screen !== "schedule" \|\| !allSessions\(S\.data\)\.some\(\(s\) => s\.id === S\.rtOpen\)\)\) S\.rtOpen = null;/);
  assert.match(src, /const closePanes = \(\) => \{[^\n]*closeCard\(\);/);
  for (const name of ["openPlan", "openChase"]) assert.ok(fnSource(name).includes("openOnly("), name);
});


test("枠の時刻を保存（data-retimesave）の通知は、保存した枠の時刻で言う（開始に合わせて動いた終了を、入力欄の古い値で言わない）", () => {
  const i = src.indexOf('q("[data-retimesave]")'), a = src.slice(i, src.indexOf('q("[data-delsess]")'));
  assert.ok(a.includes("const s = allSessions(S.data).find((x) => x.id === sid);") && a.includes("の時刻を ${s?.start}–${s?.end} に直しました") && !a.includes("${slot.end} に直しました"), a);
});

test("app.js: ヘッダーに「＋ 追加」のメニュー（タスク追加・プロジェクトを追加）だけがある（単独の「＋ 実績を追加」は廃止した）。「突発」の文字は、画面の HTML（filebar）にない", () => {
  const h = src.slice(src.indexOf('$("filebar").innerHTML ='), src.indexOf("\n", src.indexOf('$("filebar").innerHTML =')));
  assert.match(h, /<div class="menu" id="addmenu"><button class="btn primary" data-addmenu aria-haspopup="menu" aria-expanded="false"[^>]*>＋ 追加 ▾<\/button><div class="pop" role="menu">/);
  assert.ok(h.indexOf('data-addpop="task"') > 0 && h.indexOf(">タスク追加</button>") > h.indexOf('data-addpop="task"'), "タスク追加");
  assert.match(h, /data-addpop="project"[^>]*>プロジェクトを追加<\/button>/);
  assert.ok(h.includes("data-refresh") && h.includes("data-download"), "更新・JSON を書き出すは、そのまま");
  assert.ok(!h.includes("突発"), "ヘッダーに「突発」の文字がない");
  assert.ok(!/title="[^"]*突発|aria-label="[^"]*突発/.test(src), "属性の文言にも「突発」がない");
});

test("app.js: 「＋ 追加」のメニューは、ボタンで開閉し、外のクリック・Escape・項目の選択で閉じる。プロジェクトの追加は、窓（data-addpop）で開く", () => {
  assert.ok(src.includes('$("filebar").addEventListener("click"'));
  const fb = src.slice(src.indexOf('$("filebar").addEventListener("click"'), src.indexOf('$("banner").addEventListener("click"'));
  assert.match(fb, /\[data-addmenu\]/);
  assert.match(fb, /closeAddMenu\(\)/);
  assert.doesNotMatch(fb, /data-addproject-open/);
  assert.match(src, /if \(q\("\[data-addproject\]"\)\) \{ addProjectNow\(\); return; \}/);
  const cap = src.slice(src.indexOf('document.addEventListener("click", (e) => {'), src.indexOf("}, true);", src.indexOf('document.addEventListener("click", (e) => {')));
  assert.ok(cap.includes('#addmenu') && cap.includes("closeAddMenu()"), "外のクリックで閉じる。メニューの項目を押しても、枠の選択・下書きを外さない");
  assert.match(src, /e\.key === "Escape" && \$\("addmenu"\)\?\.classList\.contains\("open"\)/);
});

test("app.js: Enter で確定する欄は data-enter に一本化する。変換中（isComposing・keyCode 229）は確定しない。欄ごとのセレクタの列挙は持たない", () => {
  assert.ok(src.includes("const imeActive = (e) => e.isComposing || e.keyCode === 229;"), "変換中の判定は 1 か所");
  assert.match(src, /function enterConfirm\(e\) \{\s*const en = e\.target\.closest\?\.\("\[data-enter\]"\);\s*if \(!en \|\| e\.key !== "Enter" \|\| imeActive\(e\)\) return false;\s*e\.preventDefault\(\); ENTER\[en\.dataset\.enter\]\?\.\(en\);\s*return true;/);
  assert.match(src, /view\.addEventListener\("keydown", \(e\) => \{\s*if \(enterConfirm\(e\)\) return;/, "view の Enter");
  const map = src.slice(src.indexOf("const ENTER = "), src.indexOf("const ENTER = ") + 1500);
  for (const a of ["gadd", "aptask", "rule", "holiday", "extraday", "wait", "ckadd"]) assert.ok(new RegExp(`\\b${a}: `).test(map), a);
  for (const old of ['matches("[data-rnew]")', 'matches("[data-hnew],[data-hto],[data-hnote]")', 'matches("[data-wnew],[data-wnote]")', 'matches("[data-waitparty]")', 'matches("[data-ug=\\"title\\"]")']) assert.ok(!src.includes(old), old);
  assert.ok(!/e\.isComposing/.test(src.replace("const imeActive = (e) => e.isComposing || e.keyCode === 229;", "")), "isComposing だけで判定する箇所が残っていない（imeActive を使う）");
});

test("app.js: 入力エラーは badField で、欄の名前つきの通知・赤い欄（bad）・フォーカスにする（タスク追加・タスク名・待ち先・時刻の入力）", () => {
  const f = fnSource("badField");
  assert.match(f, /toast\(msg\)/); assert.match(f, /classList\.add\("bad"\)/); assert.match(f, /el\.focus\(\)/);
  assert.match(fnSource("submitTaskAdd"), /alertEl\.textContent = msg/, "タスク追加の窓は、窓の中に出す（toast は窓の下に隠れる）");
  assert.match(fnSource("submitGAdd"), /badField\(input, "タスク名が空です"\)/);
  assert.match(fnSource("submitWait"), /badField\(input, "待ち先が空です"\)/);
  assert.match(src, /badField\(box\.querySelector\('\[data-rt="date"\]'\)/, "時刻を直す欄の、日付の欄を赤くする");
  assert.match(fnSource("showTfError"), /\[data-tf-err\][^\n]*textContent = msg/, "時刻の部品の入力エラーは、部品の赤い文に出す");
});

test("app.js: 残りの入力エラーも、欄の名前つきの通知・赤い欄・フォーカス（badField）。toast だけで知らせる経路を持たない", () => {
  for (const old of ['toast("開始を入力してください")', 'toast("日付・時刻を入力してください")', 'toast("タスク・日付・時刻を入力してください")', 'toast("日付と時刻を入力してください")', 'toast("依頼を入力してください")', 'toast("返信を入力してください")', 'toast("変更履歴に残す理由を入力してください")', 'throw new Error("待ち先を入力してください")']) assert.ok(!src.includes(old), old);
  assert.match(src, /readTimeField\(form, "tp"\);[^]*?if \(tf\.error\) \{ showTfError\(form, tf\.error\); return; \}/, "今日へ");
  assert.match(fnSource("sendRequest"), /badField\([\s\S]*?data-ib-text[\s\S]*?"依頼が空です"\)/);
  assert.match(fnSource("replyRequest"), /badField\([\s\S]*?data-ib-reply[\s\S]*?"返信が空です"\)/);
  assert.match(fnSource("approveRequest"), /badField\([\s\S]*?data-ib-reason[\s\S]*?"変更履歴に残す理由が空です"\)/);
  assert.ok(src.includes('"待ち先が空です"') && src.includes('[data-ch="party"]'), "催促の編集");
  assert.ok(src.includes("function firstBad("), "複数の欄が悪いときは、最初の欄に移す");
});

test("app.js: 規則・休み・営業日の追加も、必須の欄が空なら firstBad で欄の名前つきに断る", () => {
  assert.ok(fnSource("addRule").includes('"キーワード", !!kw.trim()'));
  assert.ok(fnSource("addHolidayFromInput").includes('"休みの開始日", !!from.trim()'));
  assert.ok(fnSource("addWorkdayFromInput").includes('"営業日", !!date.trim()'));
});

test("theme.css: 赤い欄（.in.bad）の規則は、#view の外にある依頼の帯（#claudebar）にも届く。色は --bad（暗い配色も同じ変数を持つ）", () => {
  const sels = [...css.matchAll(/([^{}]*\.in\.bad[^{}]*)\{([^}]*)\}/g)].map((m) => ({ sel: m[1], body: m[2] }));
  assert.ok(sels.some((x) => /(^|[,\s])#view \.in\.bad/.test(x.sel)), "#view の中");
  const bar = sels.find((x) => /#claudebar \.in\.bad/.test(x.sel));
  assert.ok(bar, "#claudebar の中");
  assert.ok(bar.body.includes("outline:2px solid var(--bad)"), bar.body);
  const pop = sels.find((x) => /#addpop \.in\.bad/.test(x.sel) && /#addpop \.din\.bad/.test(x.sel));
  assert.ok(pop, "#addpop（「＋ 追加」の窓。#view の外）の中も、.din.bad と .in.bad");
  assert.ok(pop.body.includes("outline:2px solid var(--bad)"), pop.body);
  assert.equal((css.match(/--bad:/g) ?? []).length, 3, "明・暗・自動の暗の 3 か所が --bad を持つ");
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.ok(/<main[^>]*id="view"[^>]*>[\s\S]*?<\/main>/.test(html) && !/<main[^>]*id="view"[^>]*>[\s\S]*id="claudebar"[\s\S]*?<\/main>/.test(html), "#claudebar は #view の外");
});

test("app.js: 一括操作の除外の報告は、文字数に比例した表示時間で出す（3.2 秒では読み切れない）", () => {
  assert.match(src, /function toast\(msg, ms = 3200, action = null\)/);
  assert.match(src, /setTimeout\(\(\) => \{ t\.hidden = true; \}, ms\)/);
  const fn = src.slice(src.indexOf("function bulkRun("), src.indexOf("function submitWait("));
  assert.match(fn, /Math\.min\(20000, 3200 \+ skip\.length \* 120\)/);
  assert.match(fn, /toast\(`変えられるタスクがありませんでした\$\{skip\}`, ms\)/);
  assert.match(fn, /\{ ms \}\)/);
});

test("app.js: リストの一括選択は、画面がリスト以外なら外す（list → 別の画面 → list で残さない）", () => {
  const f = fnSource("renderBody");
  assert.match(f, /S\.screen !== "list"\) S\.sel\.clear\(\)/);
  assert.ok(f.indexOf('S.screen !== "list") S.sel.clear()') < f.indexOf('S.screen === "gantt"'), "画面の分岐より前");
});

test("app.js: focusSelector は、時刻を直す欄（data-rt）と一括の日数・日付・移し先の欄（data-bkv）も扱う（同期の描き直しで入力とフォーカスを失わない）", () => {
  const f = fnSource("focusSelector");
  assert.match(f, /d\.rt\b[^\n]*data-rt/);
  assert.match(f, /d\.bkv\b[^\n]*data-bkv/);
});

test("app.js: 枠の時刻を保存は、retimeSession の warning（会議との重なり）を、保存後の通知に足す", () => {
  const i = src.indexOf('q("[data-retimesave]")');
  const a = src.slice(i, src.indexOf('q("[data-actsave]")'));
  assert.match(a, /warn = r\.warning/);
  assert.match(a, /toast\([^\n]*warn/);
});

test("app.js: ガントのバーの開始つまみは、タスクなら期限を超えて動かせ、期限は元の期間を保って一緒に動く（プロジェクトは期限で止める）", () => {
  assert.match(src, /if \(kind === "t" && raw <= en && s \+ dd > en\) return \[s \+ dd, s \+ dd \+ \(en - s\)\]/);
  assert.match(src, /return \[Math\.min\(s \+ dd, en\), en\]/);
});

test("app.js: ヘッダーに「＋ 実績を追加」のボタンは無い（実績は、作業中の「終了」・予定の枠から入れる）。専用の属性・状態も残さない", () => {
  const h = src.slice(src.indexOf('$("filebar").innerHTML ='), src.indexOf("\n", src.indexOf('$("filebar").innerHTML =')));
  assert.ok(h.includes("data-addmenu") && !h.includes("実績を追加") && !h.includes("data-actadd"), "ヘッダーは「＋ 追加」のメニューだけ");
  for (const old of ["data-actadd", "actAdd", "実績を追加", "data-actcancel"]) assert.ok(!src.includes(old), old);
  assert.ok(!src.includes("recordActual(d, taskId"), "「＋ 実績を追加」の保存の経路は無い");
});

test("最後のチェックの Done の確認: onChange の ckdone の分岐で、lastCheckAsk と今日の分の判定を通して stage last を立てる。外したら ckKept から消す", () => {
  const oc = fnSource("onChange"), i = oc.indexOf("if (el.dataset.ckdone !== undefined)"), b = oc.slice(i, oc.indexOf("if (el.dataset.cktext !== undefined)", i));
  assert.ok(i > 0, "ckdone の分岐");
  assert.ok(b.includes("lastCheckAsk(") && b.includes("S.ckKept"), b);
  assert.ok(!b.includes("actualFormTask") && b.includes('el.closest(".runpane,.rb")'), "作業中の欄（.runpane）と作業中の帯（.rb）の中のチェックでは出さない: " + b);
  assert.ok(b.includes('stage: "last"') && b.includes('planDone(S.data, tid, "Done", '), b);
  assert.ok(b.includes("S.ckKept.delete(tid)"), "外したら「続ける」の記録を消す");
});

test("受入 3: 作業中の欄（.runpane）・作業中の帯（.rb）の中のチェックでは、最後の 1 つでも「Done にしますか？」（stage: \"last\"）を立てない", () => {
  const oc = fnSource("onChange"), i = oc.indexOf("if (el.dataset.ckdone !== undefined)"), b = oc.slice(i, oc.indexOf("if (el.dataset.cktext !== undefined)", i));
  assert.ok(/const inForm = !!el\.closest\("[^"]*\.runpane[^"]*"\)/.test(b) && b.includes('el.closest(".runpane,.rb")'), b);
});

test("受入 5・見直し 2: finishRun・cancelRun は、作業中のタスクの S.pendingDone・S.pendingWait を捨てる（欄が閉じたあと、行の下に確認を出し直さない）", () => {
  const drop = fnSource("dropPaneAsks");
  assert.ok(drop.includes("if (S.pendingDone?.id === info.id) S.pendingDone = null") && drop.includes("if (S.pendingWait === info.id) S.pendingWait = null") && drop.includes('info.kind !== "task"'), drop);
  for (const name of ["finishRun", "cancelRun"]) {
    const b = fnSource(name), i = b.indexOf("dropPaneAsks(info)");
    assert.ok(i > 0 && i > b.indexOf("if (apply(") && i < b.lastIndexOf("render()"), `${name}: 成功したあと、描き直しの前に捨てる: ${b}`);
  }
});

test("最終レビュー 1: switchRun は、切り替えに成功したら、前の作業中のタスクの確認を捨ててから描き直す", () => {
  const b = fnSource("switchRun"), i = b.indexOf("dropPaneAsks(prev)");
  assert.ok(i > 0 && i > b.indexOf("if (apply(") && i < b.indexOf("render();", b.indexOf("if (apply(")), b);
});

test("最終レビュー 2: setStatus は、作業中のタスクを Done にしたとき、プロジェクトの完了の確認を積まない（作業中の実績を残せなくなる）", () => {
  const b = fnSource("setStatus");
  assert.ok(/S\.data\.running\?\.kind === "task" && S\.data\.running\.taskId === id/.test(b), b);
  assert.ok(b.indexOf("wasRunning") > 0 && b.includes("!wasRunning && queueClose(before)"), b);
});

test("最後のチェックの Done の確認: 「残りをすべてチェック」（data-ckall）は確認を立てない。ckKept は loaded で空に戻す", () => {
  const j = src.indexOf('const ck = q("[data-ckall]")'), c = src.slice(j, src.indexOf('const dk = q("[data-doneok]")', j));
  assert.ok(j > 0 && !c.includes("lastCheckAsk") && !c.includes('stage: "last"'), c);
  assert.ok(fnSource("loaded").includes("S.ckKept = new Set()"));
  assert.match(src, /ckKept: new Set\(\)/);
});

test("最後のチェックの Done の確認: data-lastok は予定の枠があれば future の段へ、なければ setStatus(id, \"Done\", [])。data-lastkeep は ckKept に足して閉じる", () => {
  const i = src.indexOf('q("[data-lastok]")'), a = src.slice(i, src.indexOf("return; }", src.indexOf("setStatus(", i)) + 9);
  assert.ok(i > 0 && a.includes('stage: "future"') && a.includes('setStatus(pd.id, "Done", [])') && a.includes("S.pendingDone = null"), a);
  const j = src.indexOf('q("[data-lastkeep]")'), k = src.slice(j, src.indexOf("\n", j));
  assert.ok(j > 0 && k.includes("S.ckKept.add(") && k.includes("S.pendingDone = null") && k.includes("render()"), k);
  const d = fnSource("dropStaleAsk");
  assert.ok(d.includes('S.pendingDone?.stage === "last"') && d.includes("S.pendingDone = null"), d);
});

test("プロジェクトの完了の確認: 状態を変える 2 つの経路（setStatus・一括の状態）で、変更前の S.data を控え、apply が成功したら queueClose(before) で積む", () => {
  const ss = fnSource("setStatus");
  assert.ok(ss.includes("const before = S.data;") && /if \(apply\(/.test(ss) && ss.includes("queueClose(before)"), ss);
  const br = fnSource("bulkRun");
  assert.ok(br.includes("const before = S.data;") && br.includes('op.kind === "status" && queueClose(before)'), br);
  const q = fnSource("queueClose");
  assert.ok(q.includes("projectCloseAsks(before, S.data)") && q.includes("S.pendingClose"), q);
  assert.ok(!fnSource("apply").includes("queueClose") && !fnSource("apply").includes("projectCloseAsks"), "apply の中では判定しない（inbox の承認・規則・削除で出さない）");
  assert.equal(src.match(/(?<!function )queueClose\(before\)/g).length, 2, "呼ぶのは 2 か所だけ");
});

test("プロジェクトの完了の確認: render は先頭の 1 件を projectCloseAskHtml で出す。対象でなくなったものは dropStaleAsk で捨てる。開き直し・タブの切り替えで空にする", () => {
  const r = fnSource("render");
  assert.ok(r.includes('view.insertAdjacentHTML("afterbegin", projectCloseAskHtml(S.pendingClose[0]'), r);
  assert.ok(fnSource("dropStaleAsk").includes("projectCloseTo(S.data, a.projectId)"), fnSource("dropStaleAsk"));
  assert.ok(fnSource("loaded").includes("S.pendingClose = [];"));
  const nav = src.slice(src.indexOf('document.querySelector("nav").addEventListener("click"'));
  assert.ok(nav.slice(0, 400).includes("S.pendingClose = [];"), "タブの切り替え");
  assert.match(src, /pendingClose: \[\]/);
});

test("プロジェクトの完了の確認: data-pcok は先頭を外し、updateProject(d, pid, { status: to }) を apply する。data-pcno（続ける）は先頭を外して描き直すだけ", () => {
  const i = src.indexOf('const pco = q("[data-pcok]")'), a = src.slice(i, src.indexOf("\n", src.indexOf("\n", i) + 1));
  assert.ok(i > 0 && a.includes("S.pendingClose.shift()") && a.includes("updateProject(d, pid, { status: to })"), a);
  assert.match(src, /if \(q\("\[data-pcno\]"\)\) \{ S\.pendingClose\.shift\(\); render\(\); return; \}/);
});

test("プロジェクトの完了の確認: queueClose は積んだとき S.closeNew を立て、render の最後（スケジュールの位置の調整より後）でページの先頭へ戻す。開き直しで下ろす", () => {
  const q = fnSource("queueClose");
  assert.ok(q.indexOf("S.closeNew = true;") > q.indexOf("if (!asks.length) return false;"), "積んだときだけ: " + q);
  const r = fnSource("render"), i = r.indexOf("if (S.closeNew) { S.closeNew = false; window.scrollTo(0, 0); }");
  assert.ok(i > 0, r);
  assert.ok(i > r.indexOf("scrollToMorning()") && i > r.indexOf("window.scrollBy(0, nt - calTop)") && i > r.indexOf("window.scrollTo(0, prevY)") && i > r.indexOf("scrollIntoView("), "描き直しの最後");
  assert.ok(fnSource("loaded").includes("S.closeNew = false;"));
  assert.match(src, /closeNew: false/);
});

test("プロジェクトの完了の確認: data-pcok は、押した時点の行き先が、出した確認（先頭の to）と違えば、当てずに描き直す", () => {
  const i = src.indexOf('const pco = q("[data-pcok]")'), a = src.slice(i, src.indexOf("\n", src.indexOf("\n", i) + 1));
  assert.ok(a.includes("if (to && S.pendingClose[0]?.to !== to) { render(); return; }"), a);
  assert.ok(a.indexOf("S.pendingClose[0]?.to !== to") < a.indexOf("S.pendingClose.shift()") && a.indexOf("S.pendingClose.shift()") < a.indexOf("updateProject("), "比べてから外して当てる");
});

test("app.js: ガントのマイルストーン追加は、名前が空・日付が不正なら追加せず（firstBad）、通れば addMilestone で追加する。Enter は変換中を除き、Escape で閉じる。タスク追加とは同時に開かない", () => {
  const f = fnSource("submitMsAdd");
  assert.ok(f.includes("firstBad(") && f.includes("isDate(") && f.includes("addMilestone("), "検査と追加");
  assert.ok(f.indexOf("firstBad(") < f.indexOf("addMilestone("), "検査が先");
  assert.match(f, /S\.msAdd = null/);
  assert.match(src, /msadd: \(el\) => submitMsAdd\(el\)/);
  assert.match(src, /e\.key === "Escape" && e\.target\.matches\("\[data-msadd-name\],\[data-msadd-date\]"\)\) \{ S\.msAdd = null;/);
  assert.match(src, /const go = q\("\[data-gopen\]"\);\s*if \(go\) \{ S\.msAdd = null;/, "タスク追加を開くとき、マイルストーン追加を閉じる");
  assert.match(src, /const mo = q\("\[data-msgopen\]"\);\s*if \(mo\) \{ S\.addAt = null;/, "マイルストーン追加を開くとき、タスク追加を閉じる");
  assert.ok(src.includes("msAdd: S.msAdd"), "renderGantt へ渡す");
});

test("見出しの並び替え: dragstart は「⠿」の data-mvsec を読んで kind \"secorder\"（unit は値の JSON。pid を含む）。dragover・drop は planOrder の同じ行の読み取りで planSectionOrderAt を呼び、drop は moveSection(d, unit.pid, unit, …) を apply する", () => {
  const body = (ev) => { const i = src.indexOf(`view.addEventListener("${ev}"`); return src.slice(i, src.indexOf("\n});", i) + 4); };
  const ds = body("dragstart");
  assert.match(ds, /const ms = e\.target\.closest\("\[data-mvsec\]"\);/);
  assert.match(ds, /drag = \{ kind: "secorder", unit: JSON\.parse\(ms\.dataset\.mvsec\) \};/);
  assert.match(ds, /e\.dataTransfer\.setDragImage\(ms\.closest\("tr,\.g-label"\), 12, 12\);/);
  assert.match(ds, /mv \? \{ kind: "order", id: mv\.dataset\.mvh \}/, "タスクの ⠿ はそのまま");
  const po = src.slice(src.indexOf("function planOrder(e)"), src.indexOf("function planCkOrder("));
  assert.ok(po.includes("s.dataset.mvrow") && po.includes("planOrderAt(S.data, drag.id, rows, i, upper)"), po);
  assert.match(po, /if \(drag\.kind === "secorder"\) \{[^\n]*\s*const plan = planSectionOrderAt\(S\.data, drag\.unit, rows, i, upper\);/);
  assert.match(po, /const m = sectionDropMark\(rows, plan\.unit \?\? drag\.unit, plan\); return \{ \.\.\.plan, pos: m\.pos, row: sibs\[m\.i\] \};/, "線は、落とした行でなく、入る境目の見出し行（sectionDropMark）");
  assert.match(body("dragover"), /if \(drag\?\.kind === "order" \|\| drag\?\.kind === "secorder"\) \{/);
  const dr = body("drop");
  assert.match(dr, /if \(drag\?\.kind === "secorder"\) \{\s*e\.preventDefault\(\);\s*const p = planOrder\(e\), unit = p\?\.unit \?\? drag\.unit;\s*clearOrderLine\(\);\s*drag = null;\s*if \(p\) apply\(\(d\) => moveSection\(d, unit\.pid, unit, \{ beforeGroup: p\.beforeGroup, beforeSubgroup: p\.beforeSubgroup \}\), "並べ替えました"\);/);
});

test("theme.css: プロジェクトの状態の色。9 の変数が、ライト・ダーク（OS）・ダーク（指定）の 3 か所にある。バッジ・▾・見出し・バー・配下の行を薄くする規則を持つ", () => {
  for (const s of ["prog", "hold", "done"]) for (const k of ["c", "bg", "bar"]) {
    assert.equal(css.split(`--pj-${s}-${k}:`).length - 1, 3, `--pj-${s}-${k}`);
  }
  assert.ok(!css.includes("--pj-plan") && !css.includes("pb-plan"), "廃止した計画中（plan）の色は持たない");
  for (const s of ["prog", "hold", "done"]) assert.ok(css.includes(`.pbadge.pb-${s}{color:var(--pj-${s}-c);border-color:var(--pj-${s}-c);background:var(--pj-${s}-bg)`), s);
  for (const s of ["prog", "hold", "done"]) assert.ok(css.includes(`.pbsel:has(.pb-${s})::after{color:var(--pj-${s}-c)}`), `▾ ${s}`);
  for (const [st, s] of [["保留", "hold"], ["完了", "done"]]) {
    assert.ok(css.includes(`#view section.pg[data-pst="${st}"] .pg-head`) && css.includes(`#view section.panel[data-pst="${st}"] > .pstick`), `見出しの背景 ${st}`);
    assert.ok(css.includes(`--pj-${s}-bg`));
  }
  const R = `#view section.pg:is([data-pst="保留"],[data-pst="完了"]) .g-row:not(.g-grp):not(.g-head):not(.g-msrow):not(.g-sumrow)`;
  assert.ok(css.includes(`${R} > .g-lane,${R} > .g-label > :not(.gx),${R} > .g-label::before,${R} > .g-label::after{opacity:var(--pj-dim)}`), "ガントの行は子を薄くする");
  assert.ok(css.includes(`${R},${R} > .g-label{background-image:var(--pj-wash)}`), "ラベルの背景は不透明のまま薄める");
  assert.ok(css.includes(`#view section.panel:is([data-pst="保留"],[data-pst="完了"]) tbody tr[data-row]{opacity:var(--pj-dim)}`), "リストの行");
  assert.ok(css.includes(`#view section:is(.pg,.panel):is([data-pst="保留"],[data-pst="完了"]){--pj-dim:.55;`), "薄さ");
  assert.ok(css.includes('section.pg[data-pst="保留"] .gsum{') && css.includes("repeating-linear-gradient") && css.includes("1px dashed var(--pj-hold-c)"), "保留のバー");
  assert.ok(!css.includes("--pj-stop") && !css.includes("pb-stop") && !css.includes('data-pst="中止"'), "中止の色・バッジ・規則は持たない");
});

test("app.js: ガントのドラッグは、閉じたプロジェクトのタスクのバー・◆・全体バーでは始めない（安全網）。moveMilestone の例外も通知にする", () => {
  const md = src.slice(src.indexOf("/* ---------- ガント上のドラッグで日付を変更"), src.indexOf("/* ---------- キーボード"));
  assert.match(md, /const locked = kind === "t" && !!editLockReason\(S\.data, t\)/, "閉じたプロジェクト・Done のタスクは、動かさない（クリックで窓は開く）");
  assert.match(md, /if \(locked\) return;/, "mousemove で動かさない");
  assert.match(md, /if \(kind !== "t" && lockReasonOfProject\(p\)\) return;/, "◆・全体バーは始めない");
  assert.match(md, /try \{ result = \{ data: moveMilestone\(S\.data, pid, mIdx, dd, ms\) \}; \} catch \(err\) \{ result = \{ error: err\.message \}; \}/);
});

test("app.js: プロジェクトを閉じた直後の通知（closedMsg）は、長く出す（CLOSED_MS）", () => {
  assert.match(src, /const CLOSED_MS = 8000;/);
  assert.match(src, /apply\(\(d\) => updateProject\(d, pid, \{ status: to \}\), closedMsg\(name, to\), \{ ms: CLOSED_MS \}\)/);
  assert.match(src, /closing \? closedMsg\(p\.name, el\.value\) : "プロジェクトを更新しました", closing \? \{ ms: CLOSED_MS \} : \{\}\)/);
});

test("app.js: render() は、完了したプロジェクトのタスク（とプロジェクト）に紐づく開いている入力欄・確認を、1 つの関数でまとめて閉じる（SPEC closed-projects-readonly 流れ 7）", () => {
  const r = fnSource("render");
  assert.match(r, /dropLockedStates\(\);\s*dropStaleAsk\(\);/, "dropStaleAsk と同じ並びで呼ぶ");
  const f = fnSource("dropLockedStates");
  assert.match(f, /isTaskLocked\(/);
  assert.match(f, /isProjectClosed\(/);
  for (const k of ["tdPlan", "tdChase", "rtOpen", "pendingDone", "pendingWait", "addAt", "msAdd"]) assert.ok(new RegExp(`S\\.${k} = null`).test(f), k);
  assert.ok(!/S\.tpop = null/.test(f), "窓は、読み取り専用で開ける（流れ 4）ので閉じない");
});

test("app.js: カレンダーの枠のドラッグ・下端のつまみは、完了したプロジェクトのタスクの枠では始めない（描画の属性に加えた安全網）", () => {
  const ds = src.slice(src.indexOf('view.addEventListener("dragstart"'), src.indexOf("function planOrder("));
  assert.match(ds, /bl && sessLocked\(bl\.dataset\.dragsess\)/);
  const rz = src.slice(src.indexOf('const h = e.target.closest("[data-rz]")'), src.indexOf("blk.draggable = false"));
  assert.match(rz, /sessLocked\(h\.dataset\.rz\)/);
});

test("app.js: 「並べ替え」（data-projsort）で窓を開閉し、↑↓（data-projmv）は moveProjectOrder を apply する（窓は開いたまま）。外のクリック・Escape・画面の移動で閉じる", () => {
  assert.match(src, /q\("\[data-projsort\]"\)\) \{ S\.projSort = !S\.projSort; render\(\); return; \}/);
  assert.doesNotMatch(src, /data-projsortclose/, "閉じるボタンはない");
  assert.match(src, /document\.addEventListener\("click", \(e\) => \{[\s\S]*?if \(S\.projSort && !e\.target\.closest\("\.psort,\[data-projsort\]"\)\) \{ S\.projSort = false; render\(\); return; \}[\s\S]*?\}, true\);/, "外のクリックで閉じる（窓と「並べ替え」の中は除く。描き直しの前に判定するキャプチャ段階）");
  assert.match(src, /const pm = q\("\[data-projmv\]"\);\s*if \(pm\) \{ const \[pid, dl\] = pm\.dataset\.projmv\.split\(":"\); apply\(\(d\) => moveProjectOrder\(d, pid, Number\(dl\)\)\); return; \}/);
  assert.match(src, /e\.key === "Escape" && S\.projSort\) \{ S\.projSort = false; render\(\); return; \}/);
  assert.match(src, /projSort: S\.projSort/, "renderProjects へ渡す");
  assert.match(src, /S\.screen !== "gantt" && S\.screen !== "list"\) S\.projSort = false/, "ガント・リスト以外では閉じる");
});

test("app.js: プロジェクトの並べ替えの窓の「⠿」（data-projmvh）のドラッグ。落とし先は planProjOrderAt、drop で moveProjectTo を 1 回 apply（窓は開いたまま）", () => {
  const body = (ev) => { const i = src.indexOf(`view.addEventListener("${ev}"`); return src.slice(i, src.indexOf("\n});", i) + 4); };
  assert.match(body("dragstart"), /const pj = e\.target\.closest\("\[data-projmvh\]"\);[\s\S]*?drag = \{ kind: "projorder", id: pj\.dataset\.projmvh \}/);
  assert.match(src, /function planProjOrder\(e\) \{[\s\S]*?closest\?\.\("\[data-projrow\]"\)[\s\S]*?planProjOrderAt\(S\.data, drag\.id, /);
  const ov = body("dragover");
  assert.match(ov, /if \(drag\?\.kind === "projorder"\) \{\s*const p = planProjOrder\(e\);\s*clearOrderLine\(\);\s*if \(!p\) return;\s*e\.preventDefault\(\);\s*p\.row\.classList\.add\(p\.pos === "before" \? "drop-before" : "drop-after"\);/);
  const dr = body("drop"), at = dr.indexOf('drag?.kind === "projorder"');
  assert.match(dr, /if \(drag\?\.kind === "projorder"\) \{\s*e\.preventDefault\(\);\s*const p = planProjOrder\(e\), id = drag\.id;\s*clearOrderLine\(\);\s*drag = null;\s*if \(p\) apply\(\(d\) => moveProjectTo\(d, id, \{ beforeId: p\.beforeId \}\), "並べ替えました"\);\s*return;/);
  assert.doesNotMatch(dr.slice(at, dr.indexOf("return;", at)), /projSort/, "窓は閉じない");
});

test("app.js: 会議を手で足す入口と下書きが無い。メニューはタスク追加・プロジェクトを追加の 2 項目", () => {
  assert.doesNotMatch(src, /mtgDraft|openMeetingDraft|data-mtgadd|data-mtgsave|data-mtgcancel/);
  assert.match(src, /<div class="pop" role="menu"><button role="menuitem" data-addpop="task">タスク追加<\/button><button role="menuitem" data-addpop="project">プロジェクトを追加<\/button><\/div>/);
  for (const f of ["views/schedule.js", "theme.css"]) assert.doesNotMatch(readFileSync(new URL(`../plugins/project-lens/src/ui/${f}`, import.meta.url), "utf8"), /会議を追加|mtgadd|mtgDraft/, f);
});


test("app.js: 会議のドラッグ・下端のドラッグ・削除の結線が無い", () => {
  assert.doesNotMatch(src, /data-dragmtg|data-rzm|deleteMeeting\(|kind: "mtg"/);
});

test("app.js: 右の列の取っ手と showPrio の結線が無い。theme.css の .cols は 2 列固定で、900px 以下で 1 列", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.doesNotMatch(src, /data-pref|showPrio|d\.pref/);
  for (const s of ["side-toggle", ".cols.one", "@media(max-width:860px){.cols"]) assert.ok(!css.includes(s), s);
  for (const s of [".cols{grid-template-columns:minmax(0,1fr) clamp(260px,22vw,340px)}", "@media(max-width:900px){.cols{grid-template-columns:minmax(0,1fr)}}"]) assert.ok(css.includes(s), s);
});

test("app.js: スケジュールは日表示から始まる（保存しない）。タブの移動・週／日の切り替えは、見ている日と週／日を変えない", () => {
  assert.match(src, /sview: "day", sdate: clock\(\)\.date/);
  const i = src.indexOf('document.querySelector("nav").addEventListener');
  const body = src.slice(i, src.indexOf("});", i));
  assert.ok(!body.includes("S.sview") && !body.includes("S.sdate"));
  assert.match(src, /const sv = q\("\[data-sview\]"\); if \(sv\) \{ S\.sview = sv\.dataset\.sview; closePanes\(\); render\(\); return; \}/);
  assert.doesNotMatch(src, /save\w*\([^)]*sview/);
});

test("受入 1・17: .sday .dgrid の 2 列（minmax(0,1fr) と clamp(260px,22vw,340px)）、900px 以下で 1 列。.sday .dcols と .sday .stop>.runask の幅の規則が無い", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.ok(css.includes(".sday .dgrid{display:grid;grid-template-columns:minmax(0,1fr) clamp(260px,22vw,340px);gap:16px;align-items:start}"));
  const m = css.slice(css.indexOf("@media(max-width:900px){.sday"));
  for (const s of [".sday .dgrid{grid-template-columns:minmax(0,1fr)}", ".sday .dayright{position:static;max-height:none;overflow:visible}"]) assert.ok(m.includes(s), s);
  assert.ok(!css.includes(".sday .dcols") && !css.includes(".sday .stop>.runask"), ".dcols・.stop>.runask の幅の規則は無い");
  assert.ok(!css.includes(".tdtoday"), "「この日の予定」のドロップの強調は無い");
  assert.doesNotMatch(css, /@media\(max-width:860px\)\{[^}]*\.(cols|sday|dgrid|dayright)/);
});

test("theme.css: 日表示の操作の行（.stop）は、週表示のパネルと同じ幅。900px 以下は全幅", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.ok(css.includes(".sday .stop{width:calc(100% - clamp(260px,22vw,340px) - 16px)}"));
  const m = css.slice(css.indexOf("@media(max-width:900px){.sday"));
  assert.ok(m.includes(".sday .stop{width:auto}"));
});

test("theme.css: 切り替えの確認（.stop>.runask）は青い枠と水色の背景。日表示では操作の行（.stop）の幅＝時間軸の幅。作業中の行（.runbar）の規則は無い", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.match(css, /#view \.stop>\.runask\{[^}]*border:1px solid var\(--accent\)[^}]*background:var\(--accent-soft\)/);
  assert.ok(!css.includes("runbar") && !css.includes("rbtitle"));
});

test("app.js: 日付の移動（← → 今日・日付ボタン）は moveSdate を通り、右の領域の入力欄を閉じる", () => {
  const i = src.indexOf("function moveSdate(date)"), a = src.slice(i, src.indexOf("\n}", i));
  assert.ok(i > 0, "moveSdate");
  for (const s of ["S.sdate = date", "closePanes();", "render();"]) assert.ok(a.includes(s), s);
  assert.ok(!a.includes("taskEdit") && !a.includes("tdEditCol"), "編集欄の状態は持たない");
  const line = (k) => src.split("\n").find((l) => l.includes(k)) ?? "";
  for (const k of ['q("[data-nav]")', 'q("[data-sgoto]")', 'q("[data-day]")']) assert.ok(line(k).includes("moveSdate("), k);
  assert.ok(line('q("[data-day]")').includes('S.sview = "day"'));
});

test("app.js: 「この日へ」は、見ている日の枠の入力欄を開き、見ている日に保存する", () => {
  const j = src.indexOf("function openPlan(id)"), a = src.slice(j, src.indexOf("\n}", j));
  assert.ok(a.includes("planDefault(clock(), S.sdate)"), a);
  assert.ok(src.includes("addSession(d, id, { date: S.sdate, start, end })"));
});


/* ---------- 欄・確認の排他と、会議の選択の廃止（SPEC start-stop「共通の規則」「会議の行」） ---------- */
test("会議の選択と、会議の実績・編集の欄、行の「外す」「実績を外す」の結線は無い。Delete キーの会議の処理も無い", () => {
  for (const k of ["selMtg", "data-mtgact", "data-mtgactclear", "data-mtgclose", 'data-mtg"', "data-mact", "meetingForm", "meetingActualBox", "data-tdunplan", "data-tdactclear", "askUnplan", "actDraft", "data-ma="]) assert.ok(!src.includes(k), k);
  assert.ok(!/e\.key === "Delete"/.test(src), "Delete キーの処理");
  assert.ok(!src.includes("会議は削除できません"), "会議を消せない通知");
});

test("欄・確認は openOnly で 1 つだけ開く。clearSel は closePanes と画面だけの状態をまとめて消す（S.mtgSkipped は除く）", () => {
  const cp = src.split("\n").find((l) => l.startsWith("const closePanes = ")) ?? "";
  for (const k of ["tdPlan", "tdChase", "askSwitch"]) assert.ok(cp.includes(`S.${k} = null`), k);
  assert.ok(cp.includes("closeCard();"), "予定変更・実績修正・会議の設定は closeCard で閉じる");
  const oo = fnSource("openOnly");
  assert.match(oo, /closePanes\(\)/);
  const cs = src.split("\n").find((l) => l.startsWith("const clearSel = ")) ?? "";
  for (const k of ["closePanes()", "S.bulkAct = false"]) assert.ok(cs.includes(k), k);
  assert.ok(!cs.includes("mtgSkipped"), "「参加しない」直後の行は、別の日へ移る・読み直すときだけ消える（clearSel では消さない）");
  for (const k of ["actFix: null", "mtgSet: null", "mtgSkipped: new Set()"]) assert.ok(src.includes(k), `S の初期値 ${k}`);
  // 開く経路は、すべて openOnly を通る
  for (const [attr, kind] of [["data-rtopen", "rtOpen"], ["data-actfix", "actFix"], ["data-mtgfix", "actFix"], ["data-mtgset", "mtgSet"]]) {
    const line = src.split("\n").find((l) => l.includes(`q("[${attr}]")`) && l.includes("if (")) ?? src.slice(src.indexOf(`q("[${attr}]")`), src.indexOf(`q("[${attr}]")`) + 400);
    assert.ok(line.includes(`openOnly("${kind}"`), `${attr}: ${line}`);
  }
  assert.match(fnSource("openPlan"), /openOnly\("tdPlan"/);
  assert.match(fnSource("openChase"), /openOnly\("tdChase"/);
});

test("Esc は、開いている確認か欄の 1 つを閉じる（確認なら確認だけ）", () => {
  const k = src.slice(src.indexOf("/* ---------- キーボード ---------- */"), src.indexOf("/** Enter で確定する欄"));
  assert.match(k, /e\.key === "Escape" && S\.screen === "schedule" && S\.askSwitch\) \{ S\.askSwitch = null; render\(\); return; \}/);
  assert.match(k, /e\.key === "Escape" && S\.screen === "schedule" && anyPane\(\)\) \{ closePanes\(\); render\(\); return; \}/);
});

test("右の列へ、実績修正・確認・会議の設定・参加しない直後の状態を渡す（行の強調は渡さない）", () => {
  const so = src.split("\n").find((l) => l.startsWith("const scheduleOpts = ")) ?? "";
  for (const k of ["actFix: S.actFix", "mtgSet: S.mtgSet", "mtgSkipped: S.mtgSkipped"]) assert.ok(so.includes(k), k);
  assert.ok(!so.includes("highlight"), so);
});

test("実績修正（タスク）の保存: saveWlActual（予定の枠の実績は recordSlotActual、実績だけの枠は retimeSession。Done・完了したプロジェクトのタスクも通す）。実際の枠の種別は allSessions で引く。失敗は欄を開いたまま", () => {
  const a = src.indexOf('const afs = q("[data-actfixsave]")'), b = src.indexOf("\n  }\n", a);
  assert.ok(a > 0, "ハンドラ");
  const h = src.slice(a, b);
  assert.match(h, /allSessions\(S\.data\)\.find\(\(x\) => x\.id === sid\)/);
  assert.match(h, /readTimeField\(box, "af"\)/);
  assert.match(h, /const edit = \(d\) => saveWlActual\(d, sid, slot, now\)\.data;/);
  assert.match(h, /try \{ edit\(S\.data\); \} catch \(e\) \{ toast\(e\.message\); return; \}/, "先に試し、失敗は描き直さない（欄と入力を残す）");
  assert.match(h, /closeCard\(\); render\(\);/);
});

test("実績を外す: 確認なしで、removeWlActual（予定の枠の実績は clearActual、実績だけの枠は removeSession。Done・完了したプロジェクトのタスクも通す）。外したら欄を閉じる", () => {
  const a = src.indexOf('const acr = q("[data-actremove]")'), h = src.slice(a, src.indexOf("\n  }", a));
  assert.ok(a > 0);
  assert.match(h, /allSessions\(S\.data\)\.find\(\(x\) => x\.id === acr\.dataset\.actremove\)/);
  assert.match(h, /apply\(\(d\) => removeWlActual\(d, s\.id, now\), null, \{ quiet: true \}\)/);
  assert.match(h, /closePanes\(\); render\(\); toast\(`\$\{taskTitle\(s\.taskId\)\} の実績を外しました`\)/);
  assert.ok(!h.includes("openOnly") && !h.includes("S.ask"), h);
  assert.match(src, /q\("\[data-actfixcancel\]"\)\) \{ closePanes\(\); render\(\); return; \}/);
});

test("会議の実績修正: 保存は setMeetingActual（会議の実績を入れました／更新しました）、「実績を消す」は確認なしで clearMeetingActual", () => {
  const a = src.indexOf('const mfs = q("[data-mtgfixsave]")'), h = src.slice(a, src.indexOf("\n  }\n", a));
  assert.ok(a > 0);
  assert.match(h, /readTimeField\(box, "af"\)/);
  assert.match(h, /setMeetingActual\(d, id, \{ start: tf\.start, end: tf\.end \}, now\)/);
  assert.ok(h.includes('"会議の実績を更新しました" : "会議の実績を入れました"'), h);
  const c = src.indexOf('const mcl = q("[data-mtgclear]")'), k = src.slice(c, src.indexOf("\n  }", c));
  assert.ok(c > 0);
  assert.match(k, /clearMeetingActual\(d, id\)/);
  assert.match(k, /closePanes\(\); render\(\); toast\("会議の実績を消しました"\)/);
  assert.ok(!k.includes("openOnly") && !k.includes("S.ask"), k);
});

test("受入 9: 保存・キャンセル・削除・外すの結線は、その場入力（.inl）から欄の値を読む（.retime・.actfix を読まない）", () => {
  for (const k of ['const rts = q("[data-retimesave]")', 'const afs = q("[data-actfixsave]")', 'const mfs = q("[data-mtgfixsave]")']) {
    const a = src.indexOf(k), h = src.slice(a, src.indexOf("readTimeField(box", a));
    assert.ok(a > 0 && h.includes('.closest(".inl")'), `${k}: ${h}`);
  }
  for (const old of ['".retime"', '".actfix"', ".retime,", "closest(\".retime", "closest(\".actfix"]) assert.ok(!src.includes(old), old);
});

test("「この日から外す」（data-unday）の結線は無い", () => {
  assert.ok(!src.includes("data-unday") && !src.includes("この日から外す"));
});

test("実績を外す・消すの確認の状態と結線は、app.js・todo.js に残っていない", () => {
  const todo = readFileSync(new URL("../plugins/project-lens/src/ui/views/todo.js", import.meta.url), "utf8");
  for (const f of [src, todo]) for (const k of ["askActClear", "askMtgClear", "actclearask", "actclearok", "actclearno", "mtgclearask", "mtgclearok", "mtgclearno", "この実績を外します", "この実績の枠を消します", "この会議の実績を消します"]) assert.ok(!f.includes(k), k);
});

test("見直し 4: 日付を送る（moveSdate）・読み直す（reloadFile）と S.mtgSkipped を空にする", () => {
  assert.match(fnSource("moveSdate"), /S\.mtgSkipped = new Set\(\)/);
  assert.match(fnSource("reloadFile"), /S\.mtgSkipped = new Set\(\)/);
});

test("会議の「参加しない」は全体の描き直しで行い、直後の行を S.mtgSkipped に残す。「参加に戻す」は skip: false。日付の移動・読み直しで S.mtgSkipped を空にする", () => {
  const a = src.indexOf('const msk = q("[data-mtgskip]")'), h = src.slice(a, a + 700);
  assert.ok(a > 0);
  assert.match(h, /updateMeeting\(d, id, \{ skip: true \}\)/);
  assert.match(h, /S\.mtgSkipped\.add\(id\)/);
  assert.ok(!h.includes("partial"), "partial でない");
  assert.match(src, /updateMeeting\(d, id, \{ skip: false \}\)/);
  assert.ok(!/partial/.test(src), "partial の描き直しは無い");
  assert.match(fnSource("moveSdate"), /S\.mtgSkipped = new Set\(\)/);
  assert.match(fnSource("reloadFile"), /S\.mtgSkipped = new Set\(\)/);
  for (const k of ['q("[data-nav]")', 'q("[data-sgoto]")', 'q("[data-day]")']) assert.ok((src.split("\n").find((l) => l.includes(k)) ?? "").includes("moveSdate("), `${k}: 日付の移動は moveSdate を通る（S.mtgSkipped を空にする）`);
});

test("会議の設定: プロジェクトの select（data-mt=projectId・data-mtid）は、その場で updateMeeting の projectId を保存する", () => {
  const f = fnSource("onChange"), a = f.indexOf("el.dataset.mt"), h = f.slice(a, a + 500);
  assert.match(h, /el\.dataset\.mtid/);
  assert.match(h, /updateMeeting\(d, id, \{ projectId: v \}\)/);
  assert.ok(h.includes('"会議を更新しました"'));
});

test("focusSelector は、実績修正の欄（data-af）も扱う", () => {
  assert.match(fnSource("focusSelector"), /if \(d\.af\) return q\("data-af", d\.af\);/);
});
test("focusSelector は、週表示の日付の見出し（data-day）と日表示の ← →（data-nav）も扱う（描き直しのあとにフォーカスが BODY へ移らない）", () => {
  const f = fnSource("focusSelector");
  assert.match(f, /if \(d\.day\) return q\("data-day", d\.day\);/);
  assert.match(f, /if \(d\.nav\) return q\("data-nav", d\.nav\);/);
});

/* ---------- 作業中の開始・終了・取り消す・切り替え（SPEC start-stop） ---------- */
const lineOf = (k) => src.split("\n").find((l) => l.includes(k)) ?? "";

test("作業中: 行・上の段のボタン（data-runstart・data-runfinish・data-runcancel・data-runswitchok・data-runswitchno）を結線する", () => {
  assert.match(lineOf('q("[data-runstart]")'), /startRun\(/);
  assert.match(lineOf('q("[data-runfinish]")'), /finishRun\(\)/);
  assert.match(lineOf('q("[data-runcancel]")'), /cancelRun\(\)/);
  assert.match(lineOf('q("[data-runswitchok]")'), /switchRun\(\)/);
  assert.match(lineOf('q("[data-runswitchno]")'), /S\.askSwitch = null; render\(\);/);
});

test("作業中: 押した時点で clock() を取り、floorQuarter で切り下げ、押した時点の S.data.running を expect に、apply に値で渡す。条件は押した時点で確かめ直す", () => {
  assert.match(fnSource("flooredAt"), /floorQuarter\(c\.time\)/);
  assert.match(fnSource("seenRun"), /S\.data\.running \? \{ \.\.\.S\.data\.running \} : null/);
  const st = fnSource("startRun");
  assert.match(st, /canStart\(S\.data, target, now\)/);
  assert.match(st, /apply\(\(d\) => startRunning\(d, target, floored, \{ slotId, expect \}\)/);
  const fi = fnSource("finishRun");
  assert.match(fi, /runningInfo\(S\.data, now\)/);
  assert.match(fi, /if \(!info\.canFinish\) \{ toast\(info\.reason\);/);
  assert.match(fi, /finishRunning\(d, floored, \{ expect \}\)/);
  assert.match(fnSource("cancelRun"), /apply\(\(d\) => cancelRunning\(d, \{ expect \}\)/);
  assert.match(fnSource("switchRun"), /switchRunning\(d, ask\.target, floored, \{ expect, slotId: ask\.slotId \}\)/);
  for (const f of ["startRun", "finishRun", "cancelRun", "switchRun"]) assert.match(fnSource(f), /const expect = seenRun\(\)/, f);
});

test("作業中: ほかの作業中があるときの「開始」は、switchPreview で確かめ、切り替えられなければ通知だけ、そうでなければ openOnly で S.askSwitch を出す（差し替え）", () => {
  const st = fnSource("startRun");
  assert.match(st, /switchPreview\(S\.data, target, floored\)/);
  assert.match(st, /if \(!p\.canSwitch\) \{ toast\(p\.text\);/);
  assert.match(st, /openOnly\("askSwitch", \{ target, slotId, floored \}\)/);
  assert.match(src, /askSwitch: null/, "S の初期値");
  assert.match(lineOf("const closePanes = "), /S\.askSwitch = null/, "ほかの欄を開くと閉じる");
  assert.match(lineOf("const anyPane = "), /S\.askSwitch/);
  assert.match(lineOf("const scheduleOpts = "), /askSwitch: S\.askSwitch/);
});

test("受入 29: 「終了して開始する」で、切り下げた時刻が確認の時刻と違えば、実行せず、新しい時刻で確認を出し直す", () => {
  const sw = fnSource("switchRun");
  const i = sw.indexOf("floored.time !== ask.floored.time"), j = sw.indexOf("switchRunning(");
  assert.ok(i > 0 && i < j, "比べてから実行する");
  assert.match(sw, /S\.askSwitch = \{ \.\.\.ask, floored \}; render\(\);[^\n]*return;/);
});


test("作業中: 描き直しで、成り立たない切り替えの確認（作業中が無い・切り替えられない・開始できない）を捨てる", () => {
  const r = fnSource("render");
  assert.match(r, /if \(S\.askSwitch && \([^\n]*!S\.data\?\.running[^\n]*canStart\(S\.data, S\.askSwitch\.target, clock\(\)\)\.ok[^\n]*switchPreview\(S\.data, S\.askSwitch\.target, S\.askSwitch\.floored\)\.canSwitch\)\) S\.askSwitch = null;/);
});

// ---- タスク 7: カレンダーのブロックの「開始」「終了」「取り消す」と、押したときの強調 ----
test("受入 19: ブロックの ▶（data-runstart-block）は、data-slot の枠 ID を渡して startRun(target, slotId) を呼ぶ。■ ✕ は上の段と同じ data-runfinish・data-runcancel", () => {
  assert.match(src, /const rsb = q\("\[data-runstart-block\]"\); if \(rsb\) \{[^\n]*startRun\(kind === "meeting" \? \{ kind, eventId: id \} : \{ kind: "task", taskId: id \}, rsb\.dataset\.slot\); return; \}/);
  assert.ok(src.includes('const press = S.screen === "schedule" && Date.now() >= noBlockClickUntil && (pk === null || pk === "drag");'), "枠の中のボタン（button）の押下は、枠の押下（編集の窓・日の選択）にしない");
});

test("受入 27: ブロックの押下は blockPressKind（dnd.js）で分ける。ドラッグ・つまみの操作の直後の click は、枠の押下にしない", () => {
  assert.match(src, /const pk = blockPressKind\(q\);/);
  assert.match(src, /view\.addEventListener\("dragend", \(\) => \{[^\n]*noBlockClickUntil = Date\.now\(\) \+ 300;/, "ドラッグのあとの click は無視");
  const rz = src.slice(src.indexOf('const h = e.target.closest("[data-rz]")'), src.indexOf("/* ---------- 前のタスクの強調"));
  assert.match(rz, /noBlockClickUntil = Date\.now\(\) \+ 300;/, "つまみの操作のあとの click も無視");
});

test("受入 19: ブロックのボタンの押下（mousedown）は、ブロックのドラッグを始めない（押しているあいだ draggable を外す）", () => {
  const i = src.indexOf('blockPressKind((s) => e.target.closest(s)) !== "button"');
  assert.ok(i > 0);
  const h = src.slice(i, i + 400);
  assert.match(h, /blk\.draggable = false;/);
  assert.match(h, /document\.addEventListener\("mouseup", \(\) => \{ blk\.draggable = true; \}, \{ once: true \}\);/);
});

test("受入 28: S.wkDay を変えるのは、週が変わったときの選び直し（render）と pickWkDay だけ", () => {
  const sets = src.split("\n").filter((l) => /S\.wkDay = /.test(l));
  assert.equal(sets.length, 2, sets.join("\n"));
  assert.ok(sets.some((l) => l.includes("S.wkDay = mondayOf(clock().date)")) && sets.some((l) => l.includes("S.wkDay = day; closePanes();")), sets.join("\n"));
  assert.match(src, /wkDay: null/, "S の初期値");
  assert.ok(!lineOf("const clearSel = ").includes("wkDay"), "clearSel には入れない");
});

test("受入 10: 開始の直後、日表示は作業中の枠（data-runblk）へ scrollIntoView（block・inline とも nearest）、週表示は行へ", () => {
  const f = fnSource("showRunningRow");
  assert.ok(f.includes('if (S.sview === "day") { view.querySelector(".cal-body [data-runblk]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }'), f);
  assert.ok(f.indexOf('S.sview === "day"') < f.indexOf("rowDay()"), "日表示は行の日の判定より先");
  assert.match(f, /rowDay\(\) !== S\.data\.running\?\.date/);
  assert.ok(f.includes('view.querySelector(".tdlist>li.running")?.scrollIntoView({ block: "nearest" })'), f);
  assert.match(fnSource("startRun"), /if \(apply\(\(d\) => startRunning\([^\n]*\)\) showRunningRow\(\);/);
  assert.match(fnSource("switchRun"), /render\(\);\s*showRunningRow\(\);/);
  assert.equal(src.split("showRunningRow();").length - 1, 2, "ほかの描き直しでは動かさない");
});

test("受入 12: data-tddrop・clearTdDrop・data-tdrag・drag.today が app.js に無い", () => {
  for (const k of ["data-tddrop", "clearTdDrop", "data-tdrag", "drag.today", "drag?.today", "today: true"]) assert.ok(!src.includes(k), k);
  const i = src.indexOf('view.addEventListener("dragstart"'), ds = src.slice(i, src.indexOf("\n});", i));
  assert.ok(ds.includes('drag = li ? { kind: "task", id: li.dataset.dragtask }'), "候補は data-dragtask の分岐で kind task");
});

test("theme.css: 日表示の枠（.cal-body .blk）は、開始の直後のスクロールで、ページの固定の段と下端の帯に隠れない（scroll-margin）", () => {
  assert.ok(css.includes("#view .sday .cal-body .blk{scroll-margin-top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + var(--band-h,0px) + 8px);scroll-margin-bottom:96px}"));
});

test("週／日の切り替えで、右の列の欄（予定変更・実績修正など）を閉じる", () => {
  assert.match(src, /const sv = q\("\[data-sview\]"\); if \(sv\) \{ S\.sview = sv\.dataset\.sview; closePanes\(\); render\(\); return; \}/);
});

test("theme.css: 日表示の枠のボタン（.tlb）は高さ 20px、tl-big は 24px。.tl-btns は枠の上辺側（.tl-row の下、または同じ行の右寄せ）。.bbtns・.bbtn の規則は無い", () => {
  const rule = (sel) => new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{[^}]*\\}`).exec(css)?.[0] ?? "";
  assert.match(rule("#view .sday .tlb"), /height:20px/);
  assert.match(rule("#view .sday .blk.tl-big .tlb"), /height:24px/);
  assert.match(rule("#view .sday .blk.tl-s15 .tl-btns"), /margin-left:auto/);
  assert.ok(!css.includes(".bbtn"), ".bbtns・.bbtn の規則は無い");
  const run = /#view \.blk\.run\{[^}]*\}/.exec(css)?.[0] ?? "";
  assert.match(run, /dotted/); assert.match(run, /background:transparent/); assert.match(run, /pointer-events:none/);
  assert.ok(!/\.blk\.run \.tl-btns/.test(css), "作業中のブロックの中のボタンの規則は無い（日表示には作業中のブロックが無い）");
  for (const r of css.split(/\r?\n/).filter((l) => /\.(tlb|tl-row|tl-btns|tl-ttl|tl-ck|tl-s15|tl-s30|tl-big)\b/.test(l) && !l.startsWith("/*")))
    assert.ok(r.slice(0, r.indexOf("{")).split(",").every((s) => /^\s*#view \.sday /.test(s)), `日表示の接頭辞: ${r}`);
});

test("theme.css: どの枠のボタンも opacity:0 だけで隠し（Tab で届く）、:hover と :focus-within で opacity:1。作業中の枠（data-runblk）の例外は無い", () => {
  const lines = css.split(/\r?\n/).filter((l) => /\.tl-btns\b/.test(l) && /opacity/.test(l) && !l.startsWith("/*"));
  const hide = lines.find((l) => /^#view \.sday \.blk \.tl-btns\{[^}]*opacity:0/.test(l)) ?? "";
  assert.ok(hide.startsWith("#view .sday "), `隠す規則が無い: ${lines}`);
  assert.ok(!/display:|visibility:/.test(hide), "display・visibility では隠さない");
  assert.match(css, /#view \.sday \.blk:hover \.tl-btns,#view \.sday \.blk:focus-within \.tl-btns\{opacity:1\}/);
  assert.ok(!/data-runblk\][^{]*\.tl-btns/.test(css), "作業中の枠だけ、いつも出す例外は無い");
  const btns = css.split(/\r?\n/).filter((l) => /\.tl-btns\b/.test(l) && !l.startsWith("/*") && !/opacity:0/.test(l));
  assert.ok(btns.every((l) => !/display:none|visibility:hidden/.test(l)), "ボタンを display:none・visibility:hidden にしない");
});

test("theme.css: 縮め方は「ボタンが出ているとき、全部見せる」（旧「ボタンは常に全部見せる」は残さない）", () => {
  assert.ok(css.includes("出ているとき、全部見せる"));
  assert.ok(!css.includes("ボタンは常に全部見せる"));
});

test("theme.css: 操作の行の題の箱（.ttlbox）は最小幅を持つ（週の題と日の題で、左の組の幅をそろえる）", () => {
  const box = /#view \.toolbar \.ttlbox\{[^}]*\}/.exec(css)?.[0] ?? "";
  assert.match(box, /min-width:\s*11em/);
});

test("theme.css: 会議は緑（ライト・ダーク（OS）・ダーク（指定）の 3 か所）。未確認は点線の枠で示し、背景と枠の色はタスク（予定の背景を半分に薄めた青緑・青緑）と会議（会議の背景を半分に薄めた緑・緑）で分ける（琥珀にしない）。未確認の会議の見本（.sw.mtgun）は持たない", () => {
  const block = (re) => css.match(re)[1];
  const light = block(/:root\{([^}]*)\}/), darks = [block(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/), block(/:root\[data-theme="dark"\]\{([^}]*)\}/)];
  for (const v of ["--meeting:#D6E9C0;", "--meeting-line:#739E50;", "--meeting-ink:#2E4F14;", "--meeting-edge:#4F7F2A;", "--meeting-act:#4F7F2A;"]) assert.ok(light.includes(v), v);
  for (const d of darks) for (const v of ["--meeting:#283F1E;", "--meeting-line:#5E8E42;", "--meeting-ink:#C3E2A6;", "--meeting-edge:#7FB356;", "--meeting-act:#8CC063;"]) assert.ok(d.includes(v), v);
  assert.ok(!/--meeting[a-z-]*:\s*[a-z-]*gradient/.test(css), "会議の色の変数は単色（斜線は、未確認の枠の地だけ）");
  const unconfOf = (sel) => css.split(/\r?\n/).find((l) => l.startsWith(sel)) ?? "";
  for (const [sel, edge] of [[".blk.task.unconf{", "--warn"], [".sw.unconf.t{", "--warn"], [".blk.mtg.unconf{", "--meeting-edge"], [".sw.unconf.m{", "--meeting-edge"]]) {
    const r = unconfOf(sel);
    assert.ok(r.includes("repeating-linear-gradient(45deg") && r.includes(`border:2px dashed var(${edge})`) && r.includes(`border-left:5px dashed var(${edge})`), `${sel}: 斜線の地と太い破線`);
  }
  assert.ok(unconfOf(".blk.task.unconf{").includes("var(--warn-soft)") && unconfOf(".blk.mtg.unconf{").includes("var(--meeting)"), "作業枠は琥珀、会議は会議色の斜線");
  assert.ok(unconfOf(".sw.unconf.t{").split("{")[1] !== unconfOf(".sw.unconf.m{").split("{")[1], "凡例の見本も、作業枠と会議で違う");
  assert.ok(!css.includes(".sw.mtgun"));
});

test("theme.css: カレンダーの会議の枠の文字は、タスクの枠と同じ --ink（--meeting-ink は札 .kindtag.mtg だけ）", () => {
  assert.ok(css.includes(".blk.mtg{background:var(--meeting);color:var(--ink)}"));
  assert.ok(!css.includes(".blk.mtg{background:var(--meeting);color:var(--meeting-ink)}"));
});

test("theme.css: カレンダーの実績の枠（タスク・会議）の文字は、記録済みの行と同じ灰色（--muted）", () => {
  assert.ok(css.includes(".blk.task.act{background:var(--line-soft);color:var(--muted);"));
  assert.ok(css.includes(".blk.mtg.act{background:var(--line-soft);color:var(--muted);"));
});

test("theme.css: カレンダーの予定と会議の背景は、実績のグレー（--line-soft）と見分けられるよう少し濃い。予定は --plan-bg（--accent-soft は選択・強調に残す）、会議は --meeting と緑の細い枠（--meeting-line）。3 か所の配色に同じ変数。凡例・札・選んだ日の予定の帯も同じ変数", () => {
  const block = (re) => css.match(re)[1];
  const light = block(/:root\{([^}]*)\}/), darks = [block(/:root:not\(\[data-theme="light"\]\)\{([^}]*)\}/), block(/:root\[data-theme="dark"\]\{([^}]*)\}/)];
  assert.ok(light.includes("--plan-bg:#CDE8F0;"), "ライトの予定の背景");
  for (const d of darks) assert.ok(d.includes("--plan-bg:#1A3F4E;"), "ダークの予定の背景");
  assert.ok(light.includes("--accent-soft:#E6F1F5;") && darks.every((d) => d.includes("--accent-soft:#17323D;")), "--accent-soft は変えない（選択・強調など）");
  assert.ok(css.includes(".blk.task{background:var(--plan-bg);"));
  assert.ok(css.includes(".blk.task.plan{background:var(--plan-bg);border:1px solid var(--accent);border-left-width:4px}"));
  assert.ok(css.includes(".sw.plan{background:var(--plan-bg);border:1px solid var(--accent);border-left-width:4px}"));
  assert.ok(css.includes("#view .ktag.plan{background:var(--plan-bg);border:1px solid var(--accent)}"));
  assert.ok(css.includes(".blk.mtg{border:1px solid var(--meeting-line);border-left:4px solid var(--meeting-edge)}"));
  assert.ok(css.includes(".sw.mtg{background:var(--meeting);border:1px solid var(--meeting-line);border-left:4px solid var(--meeting-edge)}"));
  assert.ok(css.includes(".blk.task.act{background:var(--line-soft);") && css.includes(".blk.mtg.act{background:var(--line-soft);"), "実績はグレーのまま");
});

test("theme.css: 選んだ日の予定の行の札（.kindtag）と左の帯（::before。8px）。タスクは薄い青緑と青緑の縁、記録済み（.part）は青緑の塗り。会議は緑の単色と緑の縁、記録済み（.rec）は緑の塗り。期限超過の行（.late）も同じ帯", () => {
  const rule = (sel) => css.split("\n").find((l) => l.startsWith(`${sel}{`)) ?? "";
  assert.match(rule("#view .kindtag"), /font-size:10px;font-weight:700;border-radius:4px;padding:0 5px;white-space:nowrap/);
  assert.match(rule("#view .kindtag.task"), /border:1px solid var\(--accent\);color:var\(--accent\);background:var\(--surface\)/);
  assert.match(rule("#view .kindtag.mtg"), /border:1px solid var\(--meeting-edge\);color:var\(--meeting-ink\);background:var\(--meeting\)/);
  assert.ok(!css.includes("border-left:3px solid var(--meeting-edge)"), "会議の行の 3px の線はやめた");
  assert.match(rule("#view .tdlist>li:is(.tkrow,.mtgrow)::before"), /position:absolute;left:0;top:0;bottom:0;width:8px/);
  assert.match(rule("#view .tdlist>li.tkrow::before"), /background:var\(--plan-bg\);border-right:2px solid var\(--accent\)/);
  assert.match(rule("#view .tdlist>li.tkrow.part::before"), /background:var\(--accent\)/);
  assert.match(rule("#view .tdlist>li.mtgrow::before"), /background:var\(--meeting\);border-right:2px solid var\(--meeting-edge\)/);
  assert.match(rule("#view .tdlist>li.mtgrow.rec::before"), /background:var\(--meeting-act\)/);
  assert.ok(!css.includes("li.late::before") && !/li[^{]*:not\(\.late\)[^{]*::before/.test(css), "期限超過の行も帯を出す（除外しない）");
});

/* ---------- 「完了」の廃止（SPEC forms-inline） ---------- */
test("受入 1: 完了の欄と、その状態・関数・属性が src に無い", () => {
  const files = [], walk = (u) => { for (const e of readdirSync(u, { withFileTypes: true })) e.isDirectory() ? walk(new URL(`${e.name}/`, u)) : files.push(new URL(e.name, u)); };
  walk(new URL("../plugins/project-lens/src/", import.meta.url));
  assert.ok(files.length > 10, "src の全ファイル");
  const names = ["completeForm", "askDoneForm", "tdOpen", "tdCol", "tdDraft", "completeOutcome", "completeInput", "completeToday", "completeTask", "actualGate", "checkBase", "ckBase", "actAsk", "askDone(", "data-tdopen", "data-tdsave", "data-tdckall", "data-tddoneok", "data-tddoneno", "data-tdcancel", "data-tdout", "今日の分を記録", "の分を記録", "Done にして保存", "完了の入力欄"];
  for (const f of files) { const s = readFileSync(f, "utf8"); for (const k of names) assert.ok(!s.includes(k), `${f.pathname.split("/src/")[1]}: ${k}`); }
});

test("受入 5・10（Q10）: finishRun は Done の確認を立てない", () => {
  const fi = fnSource("finishRun");
  assert.ok(!fi.includes("askDone") && !fi.includes("actAsk"), fi);
  for (const f of ["finishRun", "switchRun"]) assert.match(fnSource(f), /runMsg\([^\n]*r\.notes\)/, `${f}: 通知は notes を添える`);
});

test("受入 10: 今日へ・催促・予定変更・実績修正は openOnly で 1 つだけ開き、作業中の欄（.runpane）はこの数に入らない", () => {
  const cp = src.split("\n").find((l) => l.startsWith("const closePanes = ")) ?? "";
  for (const k of ["tdPlan", "tdChase", "askSwitch"]) assert.ok(cp.includes(`S.${k} = null`), k);
  assert.ok(cp.includes("closeCard();"), "予定変更・実績修正・会議の設定は closeCard で閉じる");
  assert.ok(!cp.includes("tdOpen") && !cp.includes("running"), cp);
  const ap = src.split("\n").find((l) => l.startsWith("const anyPane = ")) ?? "";
  for (const k of ["rtOpen", "actFix", "tdPlan", "tdChase", "mtgSet", "askSwitch"]) assert.ok(ap.includes(`S.${k}`), k);
  assert.ok(!ap.includes("tdOpen") && !ap.includes("running"), ap);
  assert.match(fnSource("openOnly"), /closePanes\(\);\s*S\[kind\] = value;/);
  assert.match(fnSource("openPlan"), /openOnly\("tdPlan"/);
  assert.match(fnSource("openChase"), /openOnly\("tdChase"/);
});

test("受入 5: 描き直しで .tl-scroll の横の位置を保つ", () => {
  const f = fnSource("render");
  assert.ok(f.includes('.tl-scroll")?.scrollLeft'), "保存");
  assert.ok(f.includes("tls.scrollLeft = tlLeft"), "復元");
});

test("theme.css: 時間軸だけが横にスクロールし、縦の内側スクロールを作らない", () => {
  const rule = (sel) => css.split(/\r?\n/).find((l) => l.startsWith(sel)) ?? "";
  const sc = rule(".sday .tl-scroll{");
  assert.ok(sc.includes("overflow-x:auto") && sc.includes("overflow-y:hidden"), sc);
  assert.ok(rule(".sday .tl-scroll .cal-body{").includes("min-width:calc(var(--lanes,1) * 220px)"));
});

/* ---------- 浮かぶカード（SPEC day-timeline。受入 6・7・見直し 2） ---------- */
test("受入 6: closeCard は 3 つの状態と下書きを捨て、押したボタンへフォーカスを戻す。closePanes は closeCard を呼ぶ", () => {
  const f = fnSource("closeCard");
  for (const s of ["S.rtOpen = S.actFix = S.mtgSet = null;", "S.cardDraft = null;", "if (S.cardFrom) S.focusSel = S.cardFrom;", "S.cardFrom = null;"]) assert.ok(f.includes(s), s);
  const cp = src.split(/\r?\n/).find((l) => l.startsWith("const closePanes = ")) ?? "";
  assert.ok(cp.includes("closeCard();"), cp);
  assert.match(src, /const cardKey = \(\) => S\.rtOpen \?\? S\.actFix \?\? \(S\.mtgSet \? `m:\$\{S\.mtgSet\}` : null\);/);
  assert.match(src, /tdChase: null, rtOpen: null, [^\n]*cardDraft: null, cardFrom: null/);
  assert.match(src, /const scheduleOpts = \(\) => \(\{[^\n]*side: \{[^\n]*cardDraft: S\.cardDraft/);
  for (const [sel, attr] of [['const rto = q("[data-rtopen]")', "data-rtopen"], ['const afo = q("[data-actfix]")', "data-actfix"], ['const mso = q("[data-mtgset]")', "data-mtgset"]]) {
    const i = src.indexOf(sel), h = src.slice(i, src.indexOf("return; }", i));
    assert.ok(h.includes('S.sview === "day"') && h.includes("S.cardFrom = ") && h.includes(attr), h);
  }
});

test("受入 6: 保存の成功は closeCard（S.rtOpen = null だけにしない）", () => {
  for (const [a, b] of [['q("[data-retimesave]")', 'q("[data-delsess]")'], ['q("[data-actfixsave]")', 'q("[data-actfixcancel]")'], ['q("[data-mtgfixsave]")', 'q("[data-mtgclear]")']]) {
    const h = src.slice(src.indexOf(a), src.indexOf(b));
    assert.ok(h.includes("closeCard(); render(); toast("), h);
    assert.ok(!/S\.(rtOpen|actFix) = null; render\(\)/.test(h), h);
  }
});

test("受入 6: カードと持ち主の枠の外のクリックで閉じ、押したものの操作を続ける", () => {
  const line = src.split(/\r?\n/).find((l) => l.includes("!q(\".tlcard\")")) ?? "";
  assert.ok(line.includes('if (S.screen === "schedule" && S.sview === "day" && cardKey() && !q(".tlcard") && !q(`.blk[data-blk="${CSS.escape(cardKey())}"]`)) { S.cardFrom = null; closeCard(); render(); }'), line); // 外側クリックでは cardFrom を捨てる（closeCard が focusSel を開いたボタンへ戻すと、押した欄からフォーカスが飛ぶ）
  assert.ok(!line.includes("return"), "閉じたあと、押したものの操作もそのまま行う");
  const click = src.slice(src.indexOf('view.addEventListener("click"'));
  assert.ok(click.indexOf('!q(".tlcard")') < click.indexOf('const rs = q("[data-runstart]")'), "ほかの操作より前");
});

test("見直し 2: render は作り直す前に、開いているカードの欄を S.cardDraft に写す", () => {
  const f = fnSource("render");
  const i = f.indexOf("S.cardDraft = readCardDraft(card)");
  assert.ok(i > 0 && i < f.indexOf("const html = renderBody()"), f);
  assert.ok(f.includes("card.dataset.cardfor === cardKey()"), "開いているものと同じカードのときだけ");
  const r = fnSource("readCardDraft");
  assert.ok(r.includes("card.dataset.cardfor") && /\["date", "start", "len", "end"\]|date[^\n]*start[^\n]*len[^\n]*end/.test(r), r);
});

test("見直し 2: 変換中の Esc では閉じない（imeActive）", () => {
  const k = src.slice(src.indexOf('document.addEventListener("keydown"'));
  const i = k.indexOf('if (e.key === "Escape" && imeActive(e)) return;');
  assert.ok(i > 0 && i < k.indexOf("anyPane()"), k.slice(0, 1200));
});

test("受入 7: placeTlCard は cardPlace を使い、描き直し・.tl-scroll のスクロール・resize で呼ぶ", () => {
  const f = fnSource("placeTlCard");
  for (const s of ["cardPlace(", ".tl-scroll", ".cal-body", ".blk[data-blk="]) assert.ok(f.includes(s), s);
  assert.match(fnSource("render"), /placeTaskPop\(\);\s*placeTlCard\(\);/);
  assert.match(src, /view\.addEventListener\("scroll", \(e\) => \{ if \(e\.target\.classList\?\.contains\("tl-scroll"\)\) placeTlCard\(\); \}, true\);/);
  const rz = src.slice(src.indexOf('window.addEventListener("resize"'));
  assert.ok(rz.slice(0, 500).includes("placeTlCard();"), "resize で呼ぶ");
});

test("theme.css: 浮かぶカードの層（.tl-cards）は時間軸の上に重ね、カード（.tlcard）だけが押せる。カードの幅の上限は、時刻のレール（44px）を除いた時間軸の幅（狭い時間軸で右へはみ出さない）", () => {
  const rule = (sel) => css.split(/\r?\n/).find((l) => l.startsWith(sel)) ?? "";
  assert.equal(rule(".sday .tl-cards{"), ".sday .tl-cards{position:absolute;inset:0;pointer-events:none;z-index:2}");
  assert.equal(rule(".sday .tlcard{"), ".sday .tlcard{position:absolute;width:520px;max-width:calc(100% - 44px);pointer-events:auto;background:var(--surface);border:1px solid var(--accent);border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:8px}");
});

test("受入 11: 日表示では、Done・閉じたプロジェクトのタスクの枠の予定変更を閉じない（浮かぶカードを読み取り専用で開く）。週表示は、予定変更だけ閉じる（実績修正は、ロックの例外なので閉じない）", () => {
  const f = fnSource("dropLockedStates");
  assert.ok(f.includes('if (S.sview !== "day" && sessLocked(S.rtOpen)) S.rtOpen = null;') && !f.includes("sessLocked(S.actFix)"), f);
  assert.ok(fnSource("render").includes("if (!cardKey()) S.cardDraft = S.cardFrom = null;"), "閉じたカードの下書きと戻り先を残さない");
});

test("受入 13: 開いたときの 08:00 は、日表示では時刻のレール（.tl-rail。高さは 24 時間ちょうど）で測る（横のスクロールバーの分だけ高い .cal-grid では測らない）", () => {
  const f = fnSource("scrollToMorning");
  assert.ok(f.includes('view.querySelector(".tl-rail, .week .hrs")') && !f.includes(".cal-grid"), f);
});

test("受入 16: tl- の class を含む規則は、すべて .sday か #view .sday で始まる（日表示の新しい CSS は、週表示に漏らさない）", () => {
  const sels = css.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).flatMap((l) => [...l.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim())).flatMap((s) => s.split(",").map((x) => x.trim()));
  const tl = sels.filter((s) => /\.tl-/.test(s));
  assert.ok(tl.length > 20, "tl- の規則を拾えている: " + tl.length);
  for (const s of tl) assert.ok(s.startsWith(".sday ") || s.startsWith("#view .sday "), s);
});

test("受入 15: 日表示の押せる件名（button.tl-ttl）は、3em より縮めない（216px の列でも押せる。SPEC の縮め方の例外）。会議の件名（span）は 0 まで縮む", () => {
  const lines = css.split(/\r?\n/);
  assert.ok(lines.some((l) => l.startsWith("#view .sday .tl-row>button.tl-ttl{min-width:3em}")));
  assert.ok(lines.includes("#view .sday .tl-row>.tl-ttl{flex-shrink:1000}"), "件名を先に縮める規則は残す");
});

test("app.js: [data-cgtoggle] の押下で S.cgOpen を反転して描き直す。S.cgOpen は personal.json に書かない", () => {
  assert.ok(src.includes("cgOpen: new Map()"), "S に Map で持つ");
  const i = src.indexOf('q("[data-cgtoggle]")');
  assert.ok(i > 0, "クリックの処理がある");
  const h = src.slice(i, i + 400);
  assert.ok(h.includes("S.cgOpen.set(") && h.includes("aria-expanded") && h.includes("render()"), h);
  assert.ok(/side: \{[^}]*cgOpen: S\.cgOpen/.test(src), "scheduleOpts が side に渡す");
  assert.ok(!/store\.[^\n]*cgOpen|personal[^\n]*cgOpen|cgOpen[^\n]*personal/.test(src.replace(/\/\/.*$/gm, "")), "保存へ渡さない");
});

// ---- 作業中の帯（#runband。day-layout-v2 タスク 3） ----
test("sticky.js: --band-h を測って root に入れる（#runband の offsetHeight）", () => {
  assert.match(stk, /root\.setProperty\("--band-h", `\$\{view\.querySelector\("#runband"\)\?\.offsetHeight \?\? 0\}px`\)/);
});

test("theme.css: .sday .dayright の top・max-height と、ブロックの scroll-margin-top が var(--band-h) を含む", () => {
  const dr = css.match(/\.sday \.dayright\{position:sticky;[^}]*\}/)?.[0] ?? "";
  assert.ok(dr.includes("top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + var(--band-h,0px) + 8px)"), dr);
  assert.ok(dr.includes("max-height:calc(100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px) - var(--band-h,0px) - 76px)"), `下端は、画面の下端の依頼の帯（.ib-bar 52px）の上（24px + 52px）。列の末尾の見出し（「完了 N 件」）が帯の裏に入らない: ${dr}`);
  assert.ok(css.includes("#view .sday .cal-body .blk{scroll-margin-top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + var(--band-h,0px) + 8px)"), "開始の直後のスクロールで、帯に隠れない");
  assert.ok(css.includes("#view .sday .dayright .tdlist>li{scroll-margin-top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + var(--band-h,0px) + 8px)}"), "日表示の右の列の行（候補）も");
  assert.ok(!css.includes(".runside"), "作業中の欄の規則は残さない");
});

test("theme.css: #runband は .stop・#mtgslot の下に貼り付き（sticky）、幅は時間軸と同じ（900px 以下は auto）。帯の規則は #view #runband か #view .sday で始まる", () => {
  assert.ok(css.includes("#view #runband{position:sticky;top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px));z-index:8;background:var(--surface);width:calc(100% - clamp(260px,22vw,340px) - 16px)}"));
  assert.ok(/@media\(max-width:900px\)\{[^\n]*#view #runband\{width:auto\}/.test(css), "900px 以下は auto");
  const rules = css.split(/\r?\n/).filter((l) => /\.rb[-{ :,.]|#runband/.test(l) && /^(#|\.|@media)/.test(l)); // 規則の行（説明のコメントの行を除く）
  assert.ok(rules.length >= 4, rules.join("\n"));
  for (const l of rules) for (const sel of l.replace(/\/\*.*?\*\//g, "").replace(/^@media\([^)]*\)\{/, "").split("}").map((x) => x.split("{")[0].trim()).filter(Boolean)) for (const one of sel.split(",")) assert.ok(/^#view (#runband|\.sday )/.test(one.trim()), `${one} / ${l}`);
  assert.match(css, /#view #runband \.rb-card\{position:absolute;left:0;z-index:1;[^}]*width:520px;max-width:100%/);
});

test("theme.css: 低い窓（受入 29）: #runband は、固定の段の下の残りの半分までの高さで、中でスクロールする。浮かぶカード（.rb-card）を出している間は切らない。カードは帯（.rb）の直下（top を指定せず、元の位置）に出し、下端の依頼の帯の上に収める", () => {
  assert.ok(css.includes("#view #runband{max-height:calc((100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px)) / 2);overflow-y:auto}"), "残りの半分まで");
  assert.ok(css.includes("#view #runband:has(>.rb-card){overflow:visible}"), "カードを出している間は切らない");
  const card = css.split(/\r?\n/).find((l) => l.startsWith("#view #runband .rb-card{")) ?? "";
  assert.ok(card && !/(^|[{;])top:/.test(card.slice(card.indexOf("{"))), `top を指定しない（帯の下の「開始の時間です」の帯の下でなく、.rb の直下）: ${card}`);
  assert.ok(card.includes("max-height:calc(100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px) - var(--band-h,0px) - 52px);overflow-y:auto"), `カードの下端が、下端の依頼の帯（.ib 52px）の上に収まる（低い窓では中でスクロール）: ${card}`);
});

test("theme.css: 日表示の右の列の期限超過の候補のカード（li.late）は、左に赤の線（5px・--bad）。週表示の行（#view .tdlist>li.late）は変えない", () => {
  assert.ok(css.includes("#view .sday .dayright .tdlist>li.late{box-shadow:inset 5px 0 0 var(--bad)}"));
  assert.ok(css.includes("#view .tdlist>li.late{background:var(--surface)}"), "共通の規則はそのまま");
});

test("app.js: 帯のカードの外のクリックで閉じるとき、押した先がフォーカスを受ける部品（入力欄・ボタンなど）なら、状態の選択へフォーカスを戻さない", () => {
  const ci = src.indexOf("if (S.screen === \"schedule\" && S.sview === \"day\" && (S.pendingWait || S.pendingDone) && view.querySelector(\".rb-card\")");
  const line = src.slice(ci, src.indexOf("\n", ci));
  assert.match(line, /closeRbCard\(\); if \(q\("input,select,textarea,button,a\[href\],\[tabindex\]"\)\) S\.focusSel = null; render\(\);/, line);
});

test("app.js: 切り替えの確認が出る（S.askSwitch が立つ）とき、S.pendingWait・S.pendingDone を null にする", () => {
  const f = fnSource("startRun");
  assert.match(f, /S\.pendingWait = S\.pendingDone = null; openOnly\("askSwitch", \{ target, slotId, floored \}\);/);
});

test("app.js: Esc は、状態の確認（pendingWait・pendingDone）を閉じて状態の選択へフォーカスを戻す。帯とカードの外のクリックも同じ", () => {
  const i = src.indexOf('if (e.key === "Escape" && S.screen === "schedule" && S.askSwitch)');
  const esc = src.slice(i, src.indexOf("\n", src.indexOf("\n", i) + 1));
  assert.ok(/if \(e\.key === "Escape" && S\.screen === "schedule" && \(S\.pendingWait \|\| S\.pendingDone\) && view\.querySelector\("\.rb-card"\)\) \{ closeRbCard\(\); render\(\); return; \}/.test(esc), esc);
  assert.match(src, /const closeRbCard = \(\) => \{ S\.pendingWait = S\.pendingDone = null; S\.focusSel = '\.rb \[data-f="status"\]'; \};/);
  const ci = src.indexOf("if (S.screen === \"schedule\" && S.sview === \"day\" && cardKey() && !q(\".tlcard\")");
  const click = src.slice(ci, src.indexOf("const pk = blockPressKind(q);", ci));
  assert.match(click, /if \(S\.screen === "schedule" && S\.sview === "day" && \(S\.pendingWait \|\| S\.pendingDone\) && view\.querySelector\("\.rb-card"\) && !q\("\.rb-card,\.rb"\)\) \{ closeRbCard\(\); if \(q\("input,select,textarea,button,a\[href\],\[tabindex\]"\)\) S\.focusSel = null; render\(\); \}/);
});

test("app.js: 帯のカードの中の保存・キャンセルで閉じたあとも、状態の選択へフォーカスを戻す（render がカードの有無を見る）", () => {
  const r = fnSource("render");
  const a = r.indexOf('const fromRb = !!document.activeElement?.closest?.(".rb-card");'), draw = r.indexOf("const html = renderBody();"), back = r.indexOf('if (fromRb && !S.focusSel && !view.querySelector(".rb-card")) S.focusSel = \'.rb [data-f="status"]\';'), fs = r.indexOf("if (S.focusSel) {");
  assert.ok(a > 0 && draw > a && back > draw && fs > back, `${a} ${draw} ${back} ${fs}`);
});

test("app.js: stackBottom は作業中の帯の高さ（--band-h）も足す", () => {
  assert.ok(fnSource("stackBottom").includes('"--band-h"'));
});

// ---- 「開始の時間です」の帯（day-layout-v2 タスク 4） ----
test("app.js: [data-duemore] の押下で S.dueMore（真偽。保存しない）を反転して描き直す", () => {
  assert.ok(src.includes("dueMore: false"), "S に真偽で持つ");
  const i = src.indexOf('q("[data-duemore]")');
  assert.ok(i > 0, "ハンドラ");
  const h = src.slice(i, src.indexOf("\n", i));
  assert.ok(h.includes("S.dueMore = !S.dueMore") && h.includes("render()"), h);
  assert.ok(/dueMore: S\.dueMore/.test(src), "scheduleOpts が渡す");
  assert.ok(!/store\.[^\n]*dueMore|personal[^\n]*dueMore|dueMore[^\n]*personal/.test(src.replace(/\/\/.*$/gm, "")), "保存へ渡さない");
});

test("app.js: 帯の「開始」は、既存の [data-runstart-block] の結線（startRun。作業中があれば切り替えの確認）を通る", () => {
  const i = src.indexOf('q("[data-runstart-block]")');
  assert.ok(src.slice(i, src.indexOf("\n", i)).includes("startRun("));
  assert.ok(fnSource("startRun").includes("openOnly(\"askSwitch\""));
});

test("theme.css: .rb-due は予定色（--accent のベタ塗り・2px solid var(--act-edge)）で、#view #runband の下。新しい CSS 変数を足さない", () => {
  const l = css.split(/\r?\n/).filter((x) => x.includes(".rb-due"));
  assert.ok(l.length && l.every((x) => x.startsWith("#view #runband")), l.join("\n"));
  assert.ok(l.some((x) => x.includes("background:var(--accent)") && x.includes("border:2px solid var(--act-edge)")), l.join("\n"));
  assert.ok(!l.some((x) => /--[\w-]+\s*:/.test(x)), "変数を定義しない");
});

test("受入 24: updateBelow は描き直しのあと・ページのスクロール・resize で呼び、rAF で 1 フレームに 1 回にまとめる。参加しない・作業中の枠は数えない", () => {
  const f = fnSource("updateBelow");
  for (const s of ["belowCount(", ".tl-more", "[data-blk]", ".skip", "[data-runblk]", "belowLimit(", "window.innerHeight", ".ib-bar", ".cal-body", "hidden"]) assert.ok(f.includes(s), s);
  assert.match(fnSource("render"), /placeTlCard\(\);\s*updateBelow\(\);/);
  assert.match(src, /window\.addEventListener\("scroll", queueBelow, \{ passive: true \}\);/);
  const q = fnSource("queueBelow");
  assert.ok(q.includes("requestAnimationFrame") && q.includes("belowQueued"), q);
  const rz = src.slice(src.indexOf('window.addEventListener("resize"'));
  assert.ok(rz.slice(0, 600).includes("queueBelow();"), "resize で呼ぶ");
  const click = src.slice(src.indexOf("[data-belowmore]"));
  assert.ok(click.includes('scrollIntoView({ block: "nearest" })'), click.slice(0, 400));
});

test("theme.css: .tl-more は時間軸の下端に貼り付く（position:sticky・bottom:0・高さ 36px）。週表示に漏らさない", () => {
  const rules = css.split(/\r?\n/).filter((l) => l.startsWith("#view .sday .tl-more"));
  const main = rules.find((l) => l.startsWith("#view .sday .tl-more{")) ?? "";
  for (const s of ["position:sticky", "bottom:0", "height:36px"]) assert.ok(main.includes(s), s + ": " + main);
  assert.ok(css.includes("#view .sday .tl-more[hidden]{display:none}"), "hidden で消える");
});

test("app.js: tick は msToNextQuarter で次を予約し、固定の時計（?today=）では予約しない", () => {
  assert.match(src, /setTimeout\(\(\) => runThenRearm\(tick, scheduleTick\), msToNextQuarter\(\)\)/);
  assert.match(src, /const fixedClock = !!params\.get\("today"\)/);
  assert.match(src, /if \(!fixedClock\) scheduleTick\(\)/);
  assert.match(src, /tickAction\(\{ screen: S\.screen, busy: busy\(\), fixed: fixedClock \}\)/);
});

test("app.js: busy は入力・カード・確認・ドラッグ・押下中を見る。busy のとき render せず tickPending を立て、15 秒ごとに描き直す", () => {
  const m = src.match(/function busy\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  for (const k of ["isEditing()", "anyPane()", "S.tpop", "S.pendingWait", "S.pendingDone", "S.askSwitch", "drag", "pressing"]) assert.ok(m.includes(k), `busy に ${k} が無い`);
  assert.match(src, /S\.tickPending = true/);
  assert.match(src, /setInterval\(\(\) => \{ if \(S\.tickPending && !busy\(\)\) \{ S\.tickPending = false; render\(\); \} \}, 15000\)/);
});

test("app.js: moveNowLine は .nowline の top を calendarGeometry().tp(...) に直す", () => {
  const m = src.match(/function moveNowLine\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(m, /querySelectorAll\("\.nowline"\)/);
  assert.match(m, /calendarGeometry\(\)\.tp\(toMin\(clock\(\)\.time\)\)/);
});

test("「＋ 追加」の窓: index.html の <dialog id=addpop> は 1 つで、#toast より前、<main の外。app.js は showModal で開く", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.equal(html.match(/<dialog id="addpop"/g)?.length, 1);
  const at = html.indexOf('<dialog id="addpop"');
  assert.ok(at < html.indexOf('<div id="toast"'), "#toast より前");
  assert.ok(at > html.indexOf("</main>"), "<main> の外（</main> のあと）");
  assert.match(html, /<dialog id="addpop" aria-labelledby="addpop-title">/);
  assert.ok(src.includes("showModal("));
});

test("「＋ 追加」の窓: #addpop に keydown・click・change のリスナーを付け、Enter は imeActive で止め、Esc は早期 return する", () => {
  assert.match(src, /addpop\.addEventListener\("keydown"/);
  assert.match(src, /addpop\.addEventListener\("click"/);
  assert.match(src, /for \(const root of \[view, addpop\]\) \{[^}]*root\.addEventListener\("change"/, "change は view と #addpop の両方");
  assert.match(src, /addpop\.addEventListener\("cancel"/, "Esc（cancel）で閉じる");
  assert.match(fnSource("enterConfirm"), /imeActive\(e\)/);
  assert.match(src, /document\.addEventListener\("keydown", \(e\) => \{\s*if \(\$\("addpop"\)\?\.open\) return;/,"document の Esc は、窓が開いている間は早期 return");
});

test("toast: action を取り、action が無い呼び出しでは前のボタンを消す", () => {
  const f = fnSource("toast");
  assert.match(f, /action = null/);
  assert.match(f, /querySelector\("\.toast-act"\)\?\.remove\(\)/, "前のボタンを消す");
  assert.ok(f.indexOf('querySelector(".toast-act")?.remove()') < f.indexOf("if (action)"), "消すのは action の判定より前（action が無いときも消える）");
  assert.match(f, /action\.run\(\)/);
});

test("タスク追加の窓: ui/ の全ファイルに、上部の入力欄（urgentForm・urgentDraft・openUrgent・data-urgent-open・data-urgsave・data-urgcancel）が残らない。filebar の「タスク追加」は data-addpop=task", () => {
  const dir = new URL("../plugins/project-lens/src/ui/", import.meta.url);
  const files = [];
  const walk = (u) => { for (const e of readdirSync(u, { withFileTypes: true })) { const c = new URL(e.name + (e.isDirectory() ? "/" : ""), u); if (e.isDirectory()) walk(c); else if (/\.(js|html|css)$/.test(e.name)) files.push(c); } };
  walk(dir);
  assert.ok(files.length > 10);
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const w of ["urgentForm", "urgentDraft", "openUrgent", "data-urgent-open", "data-urgsave", "data-urgcancel", "submitUrgent"]) assert.ok(!text.includes(w), `${f.pathname} に ${w}`);
    assert.ok(!/data-ug\b/.test(text), `${f.pathname} に data-ug`);
  }
  assert.match(src, /<button role="menuitem" data-addpop="task">タスク追加<\/button>/);
});
test("タスク追加の窓: submitTaskAdd は、先に edit(S.data) を試して、検査の誤りを窓の中（data-ap-alert・aria-invalid）に出し、窓を残す。toast・badField は使わない", () => {
  const s = fnSource("submitTaskAdd");
  assert.match(s, /taskAddError\(S\.data, form\)/);
  assert.match(s, /try \{ edit\(S\.data\); \} catch/);
  assert.match(s, /\[data-ap-alert\]/);
  assert.match(s, /aria-invalid/);
  assert.match(s, /apply\(edit, null, \{ quiet: true \}\)/);
  assert.ok(s.indexOf("closeAddPop()") > s.indexOf("apply(edit"), "保存が通ってから閉じる");
  assert.ok(!/badField\(/.test(s), "窓の中の失敗は badField を使わない");
  assert.ok(s.indexOf("toast(") > s.indexOf("closeAddPop()"), "toast は、窓を閉じたあとの成功の知らせだけ");
  assert.match(s, /\{ label: "見る", run/);
  assert.match(s, /\[data-ap-status\]/);
});
test("タスク追加の窓: 追加ボタン（data-ap-submit）と件名の Enter（aptask）が submitTaskAdd へ。開始日を変えると、窓の中の期限が追従する", () => {
  assert.match(src, /\[data-ap-submit\][\s\S]{0,200}submitTaskAdd\(\{ keepOpen:/);
  assert.match(src, /aptask: \(\) => submitTaskAdd\(\{ keepOpen: false \}\)/);
  const onChange = src.slice(src.indexOf("function onChange(el)"));
  assert.match(onChange, /el\.dataset\.ap === "start"[\s\S]*el\.closest\("#addpop"\)[\s\S]*followEndDate/);
});

test("プロジェクト追加の窓: filebar の「プロジェクトを追加」は data-addpop=project。data-addproject-open は残らない。data-addproject（画面の中のボタン）は addProjectNow のまま", () => {
  assert.match(src, /<button role="menuitem" data-addpop="project">プロジェクトを追加<\/button>/);
  assert.ok(!src.includes("data-addproject" + "-open"));
  assert.match(src, /if \(q\("\[data-addproject\]"\)\) \{ addProjectNow\(\); return; \}/);
});
test("プロジェクト追加の窓: submitProjectAdd は、先に edit(S.data) を試して、検査の誤りを窓の中（data-ap-alert）に出し、窓を残す。toast・badField は失敗の経路で使わない。Enter は approject", () => {
  const s = fnSource("submitProjectAdd");
  assert.match(s, /try \{ edit\(S\.data\); \} catch/);
  assert.match(s, /\[data-ap-alert\]/);
  assert.match(s, /aria-invalid/);
  assert.match(s, /addProjectFull\(d, /);
  assert.match(s, /fail\(e\.field, e\.message\)/, "欄の名前は e.field を読む");
  assert.ok(!/\/開始日\/|\/同じ名前\/|\.test\(e\.message\)/.test(s), "文言で振り分けない");
  assert.match(s, /apply\(edit, null, \{ quiet: true \}\)/);
  assert.ok(!s.includes("badField"));
  assert.ok(s.indexOf("try { edit(S.data); }") < s.indexOf("apply(edit"), "先に試す");
  assert.ok(s.indexOf("closeAddPop()") > s.indexOf("apply(edit"), "保存できてから閉じる");
  assert.match(s, /toast\(`「\$\{name\}」を追加しました`, 8000, \{ label: "見る"/);
  assert.match(s, /S\.tpop = null; clearSel\(\)/);
  assert.match(s, /S\.screen = "list"/);
  assert.match(s, /S\.focusSel = `\[data-pf="name"\]\[data-pid="\$\{id\}"\]`/);
  assert.match(src, /approject: \(\) => submitProjectAdd\(\)/);
  assert.match(src, /addpop\.dataset\.kind === "project"\) submitProjectAdd\(\)/);
});

test("theme.css: 窓（#addpop）の日付欄（.dfield・.dpick・.dpick-in）は、#view と同じ規則が当たる", () => {
  for (const sel of [".dfield", ".dfield .din", ".dpick", ".dpick:disabled", ".dpick-in"]) {
    const esc = sel.replace(/[.:]/g, "\$&");
    assert.match(css, new RegExp(`#view ${esc}, #addpop ${esc}\{`), sel);
  }
});

test("theme.css: 稼働の会議の「編集」は折り返さない", () => {
  assert.match(css, /\.btn\[data-wlmtg\]\{[^}]*white-space:nowrap/);
});

test("稼働: ▸ の開閉はフォーカスを ▸ へ戻す。会議の実績を消す・外すは、戻り先を wlFocusAfter（表に残るか）で決める", () => {
  assert.match(src, /S\.focusSel = `\[data-wlopen="\$\{CSS\.escape\(id\)\}"\]`; render\(\); return; \}/);
  assert.match(src, /clearMeetingActual\(d, id\), null, \{ quiet: true \}\)\) wlAfterEdit\(wlFocusAfter\(S\.data,/);
  assert.match(src, /removeWlActual\(d, sid, now\), null, \{ quiet: true \}\)\) wlAfterEdit\(wlFocusAfter\(S\.data,.{0,60}taskId: s\.taskId/);
  assert.doesNotMatch(src, /\[data-wlmtg\], \[data-wlother\]|\], \[data-wlother\]/, "セレクタの並びに頼らない");
});

test("削除の 2 度押し: 削除のボタン（data-del・data-pdel・data-msdel・data-delsess）は、1 度目は armDel（描き直さない）、2 度目で実行する。5 秒・Esc・ほかのクリック・focusout・render で disarmDel", () => {
  assert.match(src, /const dbtn = q\("\[data-del\],\[data-pdel\],\[data-msdel\],\[data-delsess\]"\);\s*\n\s*if \(dbtn && !dbtn\.disabled\) \{ if \(!dbtn\.classList\.contains\("del2-armed"\)\) \{ armDel\(dbtn\); return; \} disarmDel\(\); \}/);
  assert.ok(src.includes("const DEL2_MS = 5000;") && src.includes("setTimeout(disarmDel, DEL2_MS)"), "5 秒で戻る");
  assert.match(src, /e\.key === "Escape" && armedDel\) \{ disarmDel\(\); e\.stopPropagation\(\)/, "Esc で戻る");
  assert.ok(src.includes("armedDel && !e.target.closest(\".del2-armed\")") && src.includes("view.addEventListener(\"focusout\""), "ほかの場所・フォーカスが外れたとき");
  const armFn = fnSource("armDel");
  assert.ok(!/render\(\)/.test(armFn), "1 度目は描き直さない（並びが動かない）");
  assert.match(fnSource("render"), /disarmDel\(\);/);
});

test("app.js: 見出しの開閉（S.folded）。読み込み・読み直しの成功時に既定を作り、押すと切り替え、追加で開く", () => {
  assert.match(src, /folded: new Set\(\)/, "S に持つ");
  assert.match(src, /folded: S\.folded/, "renderProjects へ渡す");
  assert.match(fnSource("loaded"), /S\.folded = initialFolded\(data\.tasks\)/);
  assert.match(fnSource("reloadFile"), /S\.data = await store\.reload\(\);\s*S\.folded = initialFolded\(S\.data\.tasks\);/, "読み直しに成功したときだけ作り直す（失敗したら触らない）");
  assert.match(src, /const sf = q\("\[data-secfold\]"\);\s*if \(sf\) \{[^}]*foldKey\(sf\.dataset\.secfold, sf\.dataset\.ag, sf\.dataset\.asg\)[^}]*S\.folded\.(has|delete|add)[\s\S]*?render\(\); return; \}/, "押すと切り替えて描き直す");
  assert.match(src, /const go = q\("\[data-gopen\]"\);\s*if \(go\) \{[^}]*S\.folded\.delete\(foldKey\(go\.dataset\.gopen, go\.dataset\.ag \?\? "", go\.dataset\.asg \?\? ""\)\)/, "ガントの「＋」は、畳んだ見出しを開く");
  assert.match(fnSource("apply"), /addedFoldKeys\(before\.tasks, next\.tasks\)[\s\S]*S\.folded\.delete/, "追加したタスクの見出しを開く");
});

test("app.js: 見出しの開閉ボタン（data-secfold）は、描き直しのあとも、キーボードのフォーカスを残す（focusSelector）", () => {
  assert.match(fnSource("focusSelector"), /d\.secfold !== undefined\) return q\("data-secfold", d\.secfold\) \+ q\("data-ag", d\.ag \?\? ""\) \+ q\("data-asg", d\.asg \?\? ""\)/);
});

test("app.js: [data-foldall] の押下で、そのプロジェクトの見出しを、toggleFolds で全部畳む／開くに切り替えて描き直す", () => {
  assert.match(src, /const fa = q\("\[data-foldall\]"\);\s*if \(fa\) \{[^}]*S\.folded = toggleFolds\(S\.folded, projectFoldKeys\(S\.data\.tasks, fa\.dataset\.foldall\)\);\s*render\(\); return; \}/);
  assert.match(fnSource("focusSelector"), /d\.foldall !== undefined\) return q\("data-foldall", d\.foldall\)/, "押したあとも、キーボードのフォーカスを残す");
});

test("app.js: タスク・見出しの並べ替えのドラッグ中は、落とし先の説明（dropLabel）を、カーソルの近くに出す（落とせない・終わったら消す）", () => {
  assert.match(src, /if \(drag\?\.kind === "order" \|\| drag\?\.kind === "secorder"\) \{\s*const p = planOrder\(e\);\s*clearOrderLine\(\);\s*if \(!p\) \{ hideTip\(\); return; \}\s*e\.preventDefault\(\);[^}]*showTip\(dropLabel\(S\.data, drag, p\), e\.clientX, e\.clientY\);/);
});

test("app.js: 描き直しで、リストの表の横位置（.tscroll を順番に）とページの横位置（scrollX）を保つ（削除・繰り返しなどの編集で頭に戻らない）", () => {
  const fn = src.slice(src.indexOf("function render()"), src.indexOf("function focusSelector"));
  assert.match(fn, /const tblLeft = \[\.\.\.view\.querySelectorAll\("\.tscroll"\)\]\.map\(\(c\) => c\.scrollLeft\)/);
  assert.match(fn, /view\.querySelectorAll\("\.tscroll"\)\.forEach\(\(c, i\) => \{ c\.scrollLeft = tblLeft\[i\] \?\? 0; \}\)/);
  assert.match(fn, /prevX = window\.scrollX/);
  assert.match(fn, /window\.scrollTo\(prevX, prevY\)/);
});

test("theme.css: ガントの固定の帯（.gtop）は、道具と凡例を 1 行に並べる（凡例は右端・小さめで、足りなければ凡例の中で折り返す。1100px 以下は、凡例を次の行へ）", () => {
  assert.match(css, /\.gtop\{[^}]*display:flex[^}]*flex-wrap:nowrap[^}]*align-items:center/);
  assert.match(css, /\.gtop \.gtools\{[^}]*margin-bottom:0/);
  assert.match(css, /\.gtop \.legend\{[^}]*flex:1 1 0[^}]*min-width:0[^}]*margin:0 0 0 auto[^}]*font-size:11px[^}]*justify-content:flex-end/);
  assert.match(css, /@media \(max-width:1100px\)\{\.gtop\{flex-wrap:wrap\}\.gtop \.legend\{flex:1 1 100%;justify-content:flex-start\}\}/);
});

test("app.js・theme.css: 見出しの「⋯」のメニューと「編集する」は、なくした（S.pmenu・closePmenuDom・data-pmenu・.pmenu・見出しの data-open の処理）", () => {
  for (const gone of ["S.pmenu", "pmenu", "closePmenuDom", "data-pmenu"]) assert.ok(!src.includes(gone), `app.js に ${gone} が残っている`);
  assert.ok(!css.includes("pmenu") && !css.includes("pm-info"), "theme.css に「⋯」のメニューの規則が残っている");
  assert.ok(!/const o = q\("\[data-open\]"\)/.test(src), "見出しの「編集する」の処理が残っている");
});

test("メモの窓: index.html に <dialog id=\"memopop\"> が 1 つ。app.js が、保存（{ memo）と memopop の click を結ぶ", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.equal((html.match(/<dialog id="memopop"/g) ?? []).length, 1);
  assert.ok(src.includes('memopop.addEventListener("click"') && src.includes("{ memo"));
});

test("クリティカルパスの窓: index.html に <dialog id=\"critpop\"> が 1 つ。app.js が critpop の click・change を結ぶ", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.equal((html.match(/<dialog id="critpop"/g) ?? []).length, 1);
  assert.ok(src.includes('critpop.addEventListener("click"') && src.includes('critpop.addEventListener("change"'));
});

test("使い方の窓: index.html に data-helpopen のボタンと <dialog id=\"helppop\"> が 1 つ。app.js が helppop の click を結び、document の Esc の早期 return に入れる", () => {
  const html = readFileSync(new URL("../plugins/project-lens/src/ui/index.html", import.meta.url), "utf8");
  assert.equal((html.match(/<dialog id="helppop"/g) ?? []).length, 1);
  assert.ok(html.includes("data-helpopen"));
  assert.ok(src.includes('helppop.addEventListener("click"') && src.includes('$("helppop")?.open'));
});

test("openTaskPop は、別のタスクへ切り替えるとき、先頭で closeTaskPop を呼ぶ。メモの保存は、apply が成功したときだけ窓を閉じる", () => {
  assert.ok(fnSource("openTaskPop").includes("S.tpop && S.tpop.id !== id) closeTaskPop();"));
  assert.ok(src.includes('if (apply((d) => updateProject(d, pid, { memo: ta.value })') && src.includes("closeMemoPop(); // 失敗"));
});
