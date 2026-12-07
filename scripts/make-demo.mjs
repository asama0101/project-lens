// 画面の確認用のデモデータを作る: demo/data.json（共有）と demo/personal.json（個人）。実データには触れない。
// 日付は「基準日」からの相対で作る。基準日は、今日の週の水曜（今日が土日なら、次の週の水曜）。
// 使い方: node scripts/make-demo.mjs [基準日 YYYY-MM-DD] [--many]
// --many: 「この週のタスク候補」が大量のときの見え方を見るため、候補になるタスクを 60 件足して demo-many/ に出す。
// 出力のあとに、HTML を開く URL の付け足し（?today=…&time=…）を出す。基準日と今日が違うときは、それを付けて開く。
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { splitData, mergeData, checkSharedShape, checkPersonalShape } from "../plugins/project-lens/src/core/split.js";
import { validate } from "../plugins/project-lens/src/core/schema.js";

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const args = process.argv.slice(2);
const many = args.includes("--many");
function baseDate() {
  const given = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (given) return new Date(given + "T00:00:00");
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const dow = t.getDay(); // 0=日
  t.setDate(t.getDate() + (dow === 0 ? 3 : dow === 6 ? 4 : 3 - dow)); // 土日は次の週の水曜、平日は同じ週の水曜
  return t;
}
const B = baseDate();
const d = (off) => { const x = new Date(B); x.setDate(x.getDate() + off); return iso(x); };
const NOW = `${d(0)}T01:00:00Z`;

// ---- プロジェクト ----
const projects = [
  { id: "AA", name: "本社コアSW更改", status: "進行中", start: d(-180), due: d(110), milestones: [{ name: "機器発注", date: d(-90) }, { name: "検証完了", date: d(30) }, { name: "本番切替", date: d(105) }] },
  { id: "AB", name: "拠点B 回線増設", status: "進行中", start: d(-90), due: d(21), milestones: [{ name: "開通", date: d(14) }] },
  { id: "AC", name: "VPN 断続切断の対処", status: "進行中", start: d(-30), due: d(10), milestones: [{ name: "原因特定", date: d(-5) }, { name: "恒久対策", date: d(9) }] },
  { id: "AD", name: "社内ポータル刷新", status: "保留", start: d(-60), due: d(60), milestones: [{ name: "方式決定", date: d(25) }] },
  { id: "AE", name: "年度末の棚卸し", status: "完了", start: d(-120), due: d(-20), milestones: [] },
  { id: "AF", name: "新人オンボーディング", status: "進行中", start: d(-14), due: d(45), milestones: [{ name: "30 日レビュー", date: d(30) }] },
];

// ---- タスク ----
const sess = (id, off, start, end, kind, actual) => ({ id, date: d(off), start, end, kind, ...(actual ? { actual: { date: d(actual.off ?? off), start: actual.start, end: actual.end } } : {}) });
const cl = (...items) => items.map(([text, done], i) => ({ id: `c${i + 1}`, text, done }));
const task = (id, projectId, title, due, status, o = {}) => ({
  id, projectId, ...(o.group ? { group: o.group, subgroup: o.sub } : {}), title, due: d(due), start: o.start == null ? null : d(o.start),
  status, memo: o.memo ?? "", predecessors: o.pred ?? [], waitingOn: o.wait ? { party: o.wait[0], since: d(o.wait[1]), ...(o.wait[2] != null ? { expected: d(o.wait[2]) } : {}) } : null,
  ...(o.important ? { important: true } : {}), ...(o.repeat ? { repeat: o.repeat } : {}), doneAt: status === "Done" ? d(o.doneAt ?? due) : null,
  ...(o.checklist ? { checklist: o.checklist } : {}), sessions: o.sessions ?? [],
});

const tasks = [
  // AA 本社コアSW更改
  task("AA-0001", "AA", "要件整理", -150, "Done", { group: "設計", sub: "要件整理", start: -180, doneAt: -152, checklist: cl(["現行構成の洗い出し", true], ["要件の一覧を作る", true], ["関係者のレビュー", true]) }),
  task("AA-0002", "AA", "機器選定・見積取得", -100, "Done", { group: "調達", sub: "機器選定", pred: ["AA-0001"], doneAt: -102 }),
  task("AA-0003", "AA", "機器の発注（ベンダーX）", -3, "Waiting", { group: "調達", sub: "機器選定", pred: ["AA-0002"], wait: ["ベンダーX", -12, 2], important: true, memo: "納期回答待ち。回答が来たら検証環境の日程を確定する" }),
  task("AA-0004", "AA", "検証環境の構築", 20, "To Do", { group: "構築", sub: "検証環境", pred: ["AA-0003"] }),
  task("AA-0005", "AA", "切替手順書の作成", 8, "In Progress", { group: "構築", sub: "切替準備", start: -20, checklist: cl(["切替の流れを書く", true], ["切り戻し手順を書く", true], ["作業時間を見積もる", false], ["レビューを受ける", false]),
    sessions: [sess("S01", -1, "13:00", "15:00", "actual"), sess("S02", 1, "14:00", "16:00", "planned"), sess("S03", 2, "10:00", "12:00", "planned")] }),
  task("AA-0006", "AA", "切替リハーサル", 60, "To Do", { group: "構築", sub: "切替準備", pred: ["AA-0004", "AA-0005"] }),
  task("AA-0007", "AA", "本番切替", 105, "To Do", { group: "構築", sub: "切替準備", pred: ["AA-0006"], important: true }),
  task("AA-0008", "AA", "ネットワーク構成図の更新", 0, "In Progress", { group: "設計", sub: "構成管理", start: -5, sessions: [sess("S04", 0, "10:30", "12:00", "planned")] }),
  task("AA-0009", "AA", "運用保守の引き継ぎ資料", 40, "To Do", { group: "移行", sub: "運用", pred: ["AA-0005"] }),
  task("AA-0010", "AA", "監視設定の見直し", 4, "In Progress", { group: "構築", sub: "監視", start: -6, important: true, checklist: cl(["現行のしきい値を一覧にする", true], ["不要な通知を洗い出す", true], ["新しいしきい値を決める", true], ["検証環境で試す", false], ["運用チームへ共有する", false]),
    sessions: [sess("S05", -2, "10:30", "11:30", "actual"), sess("S06", 0, "09:00", "10:00", "actual")] }),
  task("AA-0011", "AA", "ライセンス契約の確認", 6, "Waiting", { group: "調達", sub: "契約", wait: ["法務", -2] }),
  task("AA-0012", "AA", "旧機器の廃棄手配", 90, "To Do", { group: "移行", sub: "撤去" }),
  // AB 拠点B 回線増設
  task("AB-0001", "AB", "回線の申込", -60, "Done", { start: -90, doneAt: -62 }),
  task("AB-0002", "AB", "ルータ設定の作成", 1, "In Progress", { start: -1, checklist: cl(["IP 設計を確認する", true], ["設定ファイルを書く", false], ["試験機で読み込む", false]),
    sessions: [sess("S07", -1, "15:00", "16:00", "actual"), sess("S08", 0, "15:00", "16:30", "planned"), sess("S09", 1, "10:00", "12:00", "planned")] }),
  task("AB-0003", "AB", "現地工事の立会い調整", 10, "Waiting", { pred: ["AB-0001"], wait: ["通信事業者", -9, 3], memo: "工事日の候補は 2 つ出ている" }),
  task("AB-0004", "AB", "開通試験", 14, "To Do", { pred: ["AB-0002", "AB-0003"], important: true }),
  task("AB-0005", "AB", "回線図の更新", -4, "In Progress", { start: -10, sessions: [sess("S10", -1, "11:00", "12:00", "planned")] }),
  task("AB-0006", "AB", "拠点Bへの機器発送", 8, "To Do", { pred: ["AB-0002"], sessions: [sess("S11", 6, "10:00", "11:00", "planned")] }),
  task("AB-0007", "AB", "利用者への案内文", 12, "To Do"),
  // AC VPN 断続切断の対処
  task("AC-0001", "AC", "ログの収集", 1, "In Progress", { start: -3, important: true,
    sessions: [sess("S12", -2, "09:00", "10:00", "planned", { start: "09:10", end: "10:10" }), sess("S13", 1, "09:00", "10:00", "planned")] }),
  task("AC-0002", "AC", "ベンダーへ問い合わせ", 4, "Waiting", { pred: ["AC-0001"], wait: ["ベンダーY", -1] }),
  task("AC-0003", "AC", "恒久対策の適用", 10, "To Do", { pred: ["AC-0002"] }),
  task("AC-0004", "AC", "再現手順の整理", -6, "Done", { start: -12 }),
  task("AC-0005", "AC", "暫定対策の適用", -3, "Done", { doneAt: -4, checklist: cl(["設定を変更する", true], ["30 分の監視で再発しないことを見る", true]) }),
  // AD 社内ポータル刷新（保留）
  task("AD-0001", "AD", "要件ヒアリング", -50, "Done", { start: -60 }),
  task("AD-0002", "AD", "画面設計", 20, "In Progress", { start: -30, memo: "社内の優先度見直しで保留中" }),
  task("AD-0003", "AD", "認証基盤の検討", 40, "To Do", { pred: ["AD-0002"] }),
  task("AD-0004", "AD", "移行計画", 55, "To Do", { pred: ["AD-0003"] }),
  // AE 年度末の棚卸し（完了）
  task("AE-0001", "AE", "資産の一覧化", -60, "Done", { start: -120 }),
  task("AE-0002", "AE", "現物の確認", -40, "Done", { pred: ["AE-0001"] }),
  task("AE-0003", "AE", "差異の報告", -22, "Done", { pred: ["AE-0002"] }),
  // AF 新人オンボーディング
  task("AF-0001", "AF", "アカウント発行", -10, "Done", { group: "準備", sub: "アカウント", doneAt: -11 }),
  task("AF-0002", "AF", "席・機器の手配", -9, "Done", { group: "準備", sub: "手配" }),
  task("AF-0003", "AF", "研修資料の準備", 2, "In Progress", { group: "研修", sub: "資料", start: -4, checklist: cl(["全体の流れを決める", true], ["各回の資料を作る", false], ["確認用のテストを作る", false]),
    sessions: [sess("S14", 0, "13:30", "14:30", "planned"), sess("S15", 2, "14:00", "15:30", "planned")] }),
  task("AF-0004", "AF", "メンター面談", 3, "To Do", { group: "研修", sub: "面談", important: true, repeat: { unit: "week" } }),
  task("AF-0005", "AF", "月次の振り返り", 19, "To Do", { group: "研修", sub: "面談", repeat: { unit: "month", day: 25 } }),
  task("AF-0006", "AF", "30 日レビューの設定", 30, "To Do", { group: "研修", sub: "面談", pred: ["AF-0003"] }),
  // プロジェクトなし
  task("ZZ-0001", null, "問い合わせ対応", 1, "In Progress", { start: -2, sessions: [sess("S16", -1, "16:30", "17:30", "actual"), sess("S17", 0, "16:30", "17:30", "planned")] }),
  task("ZZ-0002", null, "経費精算", 2, "To Do"),
  task("ZZ-0003", null, "週次報告の作成", 2, "To Do", { important: true, repeat: { unit: "week" } }),
  task("ZZ-0004", null, "資料の整理", -1, "Done", { start: -3, sessions: [sess("S18", -1, "09:00", "09:45", "actual")] }),
  task("ZZ-0005", null, "来週の予定調整", 5, "To Do"),
];

// ---- 会議（個人） ----
const ev = (id, off, start, end, title, o = {}) => ({ id, date: d(off), start, end, title, source: o.manual ? "manual" : "mcp", skip: !!o.skip, externalId: o.manual ? null : `ext-${id}`,
  ...(o.confirmed != null ? { confirmed: o.confirmed } : {}), ...(o.project ? { projectId: o.project, projectBy: o.by ?? "rule" } : {}), ...(o.actual ? { actual: o.actual } : {}) });
// --many: 期限が今週の前後に散らばる、候補になるタスク。長い件名・待ち・重要・チェックリストも混ぜる
if (many) {
  const pids = ["AA", "AB", "AC", "AF", null];
  const titles = ["定例作業の確認と関係者への共有", "設定変更の影響調査", "ベンダーへの見積依頼の取りまとめ", "手順書のレビュー指摘への対応", "障害報告書の作成", "棚卸しの差異の確認", "研修資料の更新", "問い合わせ対応（内容の切り分けと一次回答）"];
  for (let i = 0; i < 60; i++) {
    const pid = pids[i % pids.length], due = (i % 12) - 7; // 期限は今日の 7 日前から 4 日後まで
    const st = i % 10 === 0 ? "Waiting" : i % 2 ? "In Progress" : "To Do";
    tasks.push(task(`${pid ?? "ZZ"}-${String(1000 + i)}`, pid, titles[i % titles.length], due, st, {
      important: i % 7 === 0, ...(st === "Waiting" ? { wait: [["ベンダーX", "ベンダーY", "法務"][i % 3], due - 5] } : {}),
      ...(i % 5 === 0 ? { checklist: cl(["下書き", true], ["確認", false], ["共有", false]) } : {}),
    }));
  }
}
const events = [
  ev("m01", -2, "13:00", "14:00", "週次の進捗確認", { confirmed: true, project: "AA", actual: { start: "13:05", end: "13:50" } }),
  ev("m02", -2, "15:00", "16:00", "部内会議", { confirmed: false }),
  ev("m03", -1, "10:00", "11:00", "ベンダーY 電話会議", { confirmed: true, project: "AC" }),
  ev("m04", -1, "14:00", "15:00", "採用面接", { skip: true, confirmed: true }),
  ev("m05", 0, "09:30", "10:30", "NW運用定例", { confirmed: true }),
  ev("m06", 0, "13:00", "14:00", "ベンダーX 打合せ", { manual: true, project: "AA" }),
  ev("m07", 0, "13:30", "14:30", "新人研修の準備会", {}),
  ev("m08", 0, "17:00", "18:00", "チーム雑談"),
  ev("m09", 1, "10:00", "11:00", "部内会議"),
  ev("m10", 1, "15:00", "16:30", "設計レビュー", { project: "AA", by: "manual" }),
  ev("m11", 2, "11:00", "12:00", "通信事業者との調整", { project: "AB" }),
  ev("m12", 2, "16:00", "17:00", "週次の振り返り"),
  ev("m13", 5, "10:00", "12:00", "キックオフ・ワークショップ"),
  ev("m14", 6, "13:00", "14:00", "NW運用定例"),
  ev("m15", 7, "11:00", "12:00", "ベンダーX 納期確認", { project: "AA" }),
  ev("m16", 8, "15:00", "16:00", "全社説明会", { skip: true }),
  // 今日の会議の状態（time=10:15 で見る）: 終わって実績あり（m17）・終わって未確認（m18）・始まって実績なし（m19。開始を押せる）・参加しない（m20）。予定は m06（手入力）〜m08、m05 は確認済み（実績は予定どおり）
  ev("m17", 0, "08:30", "09:00", "朝会", { confirmed: true, actual: { start: "08:30", end: "08:50" } }),
  ev("m18", 0, "08:00", "08:30", "部内連絡会", { confirmed: false }),
  ev("m19", 0, "10:00", "11:00", "ベンダーY 定例", { project: "AC" }),
  ev("m20", 0, "11:00", "11:30", "全社朝礼", { skip: true }),
];

const prev = (n) => d(-9 - 7 * n);
const data = {
  version: 1,
  settings: {
    waitingLongDays: 7,
    projectRules: [{ keyword: "ベンダーX", projectId: "AA" }, { keyword: "ベンダーY", projectId: "AC" }, { keyword: "通信事業者", projectId: "AB" }],
    labels: { group: "大項目", subgroup: "中項目" },
    holidays: [{ date: d(9), kind: "祝日" }, { date: d(12), kind: "有給" }],
    workdays: [{ date: d(10) }],
    selfNames: ["自分"], selfEmails: ["demo@example.com"],
  },
  projects, tasks, events,
  reviews: { [prev(0)]: "会議が多く、手順書に手が回らなかった。監視設定は予定どおり進んだ。", [prev(1)]: "ベンダーX の回答待ちで、調達の作業が止まった。その間に構成図を進められた。", [prev(2)]: "新人の受け入れ準備に時間を取られ、VPN の調査が後ろにずれた。" },
  changeLog: [
    { at: d(-12), taskIds: ["AA-0003", "AA-0004"], reason: "ベンダーX の納期回答が遅れたため", cause: "ベンダー", deltaDays: 7 },
    { at: d(-8), taskIds: ["AB-0003"], reason: "通信事業者の工事日程が決まらないため", cause: "ベンダー", deltaDays: 10, source: "calendar" },
    { at: d(-5), taskIds: ["AB-0005"], reason: "他の対応を優先したため", cause: "自分", deltaDays: 3 },
    { at: d(-3), taskIds: ["AD-0002", "AD-0003"], reason: "社内の優先度見直しで保留にしたため", cause: "社内", deltaDays: 30 },
    { at: d(-20), taskIds: ["AA-0005"], reason: "WBS の取り込みで期限が動いた", cause: "その他", deltaDays: 2, source: "wbs" },
  ],
  inbox: { watching: null, requests: [
    { id: "R1", at: NOW, projectId: "AA", status: "pending", thread: [{ role: "user", at: NOW, text: "AA-0003 が 5 日遅れた" }], proposal: null, result: null },
    { id: "R2", at: `${d(-2)}T01:00:00Z`, projectId: "AB", status: "applied", thread: [{ role: "user", at: `${d(-2)}T01:00:00Z`, text: "AB-0005 の期限を 3 日後ろにしたい" }], proposal: null, result: "AB-0005 の期限を後ろにしました" },
    { id: "R3", at: `${d(-1)}T01:00:00Z`, projectId: null, status: "question", thread: [{ role: "user", at: `${d(-1)}T01:00:00Z`, text: "来週の準備のタスクを足して" }, { role: "claude", at: `${d(-1)}T01:10:00Z`, text: "どのプロジェクトに足しますか。" }], proposal: null, result: null },
  ] },
};

// ---- 検証と書き出し ----
const { errors, warnings } = validate(data, { date: d(0), time: "10:15" });
if (errors.length) { console.error("検証エラー:\n" + errors.join("\n")); process.exit(1); }
const { shared, personal } = splitData(data);
checkSharedShape(shared); checkPersonalShape(personal);
const back = mergeData(shared, personal);
if (back.tasks.length !== tasks.length || back.events.length !== events.length) { console.error("分割して戻したときに件数が合いません"); process.exit(1); }

const out = fileURLToPath(new URL(many ? "../demo-many/" : "../demo/", import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(out + "data.json", JSON.stringify(shared, null, 2) + "\n");
writeFileSync(out + "personal.json", JSON.stringify(personal, null, 2) + "\n");
console.log(`出力しました: ${out}data.json / personal.json（タスク ${tasks.length}・会議 ${events.length}・プロジェクト ${projects.length}）`);
if (warnings.length) console.log("注意:\n" + warnings.join("\n"));
console.log(`基準日: ${d(0)}（水曜）。HTML を開く URL の付け足し: ?today=${d(0)}&time=10:15`);
