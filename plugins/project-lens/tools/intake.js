// 使い方: node tools/intake.js <コマンド> <data.json> [--mine <個人ファイル>] ...   （コマンドの一覧は引数なしで実行すると出る）
// 個人ファイルは、同じフォルダの personal.json（別の場所なら --mine）。予定表の会議（events）は個人ファイル、タスク・規則は data.json に入る。
// 取り込み（WBS・予定表）と、会議のプロジェクト規則、WBS の列の対応を扱う。結果は JSON で標準出力へ。
// *-plan・*-list・*-get は data.json を書かない。*-apply・*-set・*-remove は検証に通ったときだけ書く。
import { createHash } from "node:crypto";
import { realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, resolve, join, relative, isAbsolute } from "node:path";
import { today, isDate, nowLocal } from "../src/core/dates.js";
import { readJson, readData, saveData, takeMineOrExit, out } from "./cli.js";
import { assignMeetingProjects, setProjectRule, removeProjectRule } from "../src/core/rules.js";
import { planWbsImport, applyWbsImport, getWbsMapping, setWbsMapping } from "../src/import/wbs.js";
import { planCalendarSync, planAutoSync, calendarFilters } from "../src/import/calendar.js";
import { readMcpConfig, validateMcpConfig } from "../src/import/mcpconf.js";
import { takeData, pickHome } from "./home.js";

const USAGE = `使い方: node tools/intake.js <コマンド> <data.json> ...   （個人ファイルは同じフォルダの personal.json。別の場所なら --mine <ファイル> を付ける）
  wbs-plan | wbs-apply   <data.json> <projectId> <rows.json> [--source <取り込んだファイル名>] [--plan-key <planKey>]   (--source は wbs-apply の取り込み記録用。--plan-key は wbs-apply で必須。wbs-plan が出す planKey を渡す。承認した変更案と違うとき、書かずに止める)
  calendar-auto                  <data.json> <fetched.json> <開始日> <終了日> [--data <置き場>]   (自動更新。見張りと /project-lens:intake calendar が使う。承認の確認なしで書く。終わった会議・確認済みの会議は変えず、取得が 0 件、または取得に無い会議が多すぎる（3 件以上で、終わっていない取り込み済みの半数超）なら消さない)
  calendar-plan | calendar-apply <data.json> <fetched.json> <開始日> <終了日> [--data <置き場>] [--plan-key <planKey>]   (--data は、予定表の MCP の指定（project-lens-mcp.json）の置き場。除外設定（自分のメールアドレスなど）は、個人ファイルの設定から読む。環境変数 PROJECT_LENS_HOME が優先。--plan-key は calendar-apply で必須。calendar-plan が出す planKey（消える会議の ID の指紋）を渡すと、確認した削除の一覧と違うとき、書かずに止める)
  rules-list | rules-apply <data.json>
  rules-set              <data.json> <keyword> <projectId>
  rules-remove           <data.json> <keyword>
  mapping-get            <data.json> <projectId>
  mapping-set            <data.json> <projectId> <mapping.json>
  fetched-remove         <パス>   (取得した予定の一時ファイル（一時フォルダの下の project-lens-fetched-*.json）だけを消す。ほかは消さず、理由を出して終わる。ファイルが無ければ何もしない。data.json は読まない)`;

const usage = () => { console.error(USAGE); process.exit(2); };

/** 変更案（追加と更新）の指紋。承認した案と、書く時点の案が同じかを、wbs-apply が確かめるために使う */
const planKey = (plan) => createHash("sha256").update(JSON.stringify({ add: plan.add, update: plan.update })).digest("hex").slice(0, 16);

/** 消える会議（removed）の ID の指紋。確認した削除の一覧と、書く時点の一覧が同じかを、calendar-apply が確かめるために使う */
const removedKey = (removed) => createHash("sha256").update(JSON.stringify(removed.map((e) => e.id).sort())).digest("hex").slice(0, 16);

/** 取得した予定（参加者のメールアドレスを含む）の一時ファイルを消す。見張り中に任意のファイルを消せないよう、名前と置き場所を確かめる */
function removeFetched(p) {
  const target = resolve(p), name = basename(target);
  if (!name.startsWith("project-lens-fetched-") || !name.endsWith(".json")) throw new Error(`消しません: ファイル名が project-lens-fetched-*.json ではありません（${name}）`);
  const norm = (x) => (process.platform === "win32" ? x.toLowerCase() : x);
  let dir;
  try { dir = realpathSync(dirname(target)); } catch { return; } // 置き場が無ければ、ファイルも無い
  const rel = relative(norm(realpathSync(tmpdir())), norm(dir));
  if (rel.split(/[\\/]/)[0] === ".." || isAbsolute(rel)) throw new Error(`消しません: 一時フォルダ（${tmpdir()}）の下にありません`);
  rmSync(join(dir, name), { force: true });
}

// コマンド名 → [必要な引数の数(コマンド名を除く), 実行]
const COMMANDS = {
  "wbs-plan": [3, (d, [, pid, rows]) => { const plan = planWbsImport(d, pid, readJson(rows)); out({ ...plan, planKey: planKey(plan) }); }],
  "wbs-apply": [3, (d, [path, pid, rows], o) => {
    const plan = planWbsImport(d, pid, readJson(rows));
    if (o.planKey == null) throw new Error("--plan-key がありません。wbs-plan が出す planKey を渡してください。何も書いていません");
    if (o.planKey !== planKey(plan)) throw new Error("承認した変更案と、いまのデータでの変更案が違います（承認を待つ間に、データか rows.json が変わりました）。何も書いていません。wbs-plan をやり直して、確認を取ってください");
    saveData(path, applyWbsImport(d, pid, plan, { today: today(), source: o.source }), undefined, { mine: o.mine });
    out({ ok: true, summary: { added: plan.add.length, updated: plan.update.length }, rejected: plan.rejected, warnings: plan.warnings });
  }],
  "calendar-plan": [4, (d, [, f, s, e], o) => {
    const { added, updated, removed, excluded, warnings: planWarnings } = planCalendarSync(d, readJson(f), { start: s, end: e }, o.calendar);
    const warnings = [...planWarnings, ...o.legacyWarnings];
    const gone = new Set(excluded.map((e) => e.externalId));
    const removedByExclusion = removed.filter((e) => gone.has(e.externalId)).map((e) => ({ id: e.id, title: e.title, date: e.date, confirmed: !!e.confirmed })); // 対象外になって消える取り込み済みの会議。確認済みの実績も消えるので、承認の前に見せる
    out({ added, updated, removed, excluded: excluded.map(({ externalId, title, date, start, end }) => ({ externalId, title, date, start, end })), removedByExclusion, warnings, planKey: removedKey(removed) }); // 参加者（メールアドレス）は出さない
  }],
  "calendar-apply": [4, (d, [path, f, s, e], o) => {
    const plan = planCalendarSync(d, readJson(f), { start: s, end: e }, o.calendar);
    if (o.planKey == null) throw new Error("--plan-key がありません。calendar-plan が出す planKey を渡してください。何も書いていません");
    if (o.planKey !== removedKey(plan.removed)) throw new Error("確認した削除の一覧と、いまの削除の対象が違います（確認を待つ間に、データか fetched.json が変わりました）。何も書いていません。calendar-plan をやり直して、確認を取ってください");
    saveData(path, plan.data, undefined, { mine: o.mine }); // 検証は saveData が行う
    out({ ok: true, summary: { added: plan.added.length, updated: plan.updated.length, removed: plan.removed.length, excluded: plan.excluded.length }, warnings: [...plan.warnings, ...o.legacyWarnings] });
  }],
  "calendar-auto": [4, (d, [path, f, s, e], o) => {
    const plan = planAutoSync(d, readJson(f), { start: s, end: e }, o.calendar, nowLocal());
    saveData(path, plan.data, undefined, { mine: o.mine }); // 検証は saveData が行う
    out({ ok: true, summary: { added: plan.added.length, updated: plan.updated.length, removed: plan.removed.length, excluded: plan.excluded.length, held: plan.held.length }, held: plan.held, blocked: plan.blocked, warnings: [...plan.warnings, ...o.legacyWarnings] });
  }],
  "rules-list": [1, (d) => out(d.settings?.projectRules ?? [])],
  "rules-apply": [1, (d, [path], o) => { saveData(path, assignMeetingProjects(d), undefined, { mine: o.mine }); out({ ok: true }); }],
  "rules-set": [3, (d, [path, k, pid], o) => { saveData(path, setProjectRule(d, k, pid), undefined, { mine: o.mine }); out({ ok: true }); }],
  "rules-remove": [2, (d, [path, k], o) => { saveData(path, removeProjectRule(d, k), undefined, { mine: o.mine }); out({ ok: true }); }],
  "mapping-get": [2, (d, [, pid]) => out(getWbsMapping(d, pid))],
  "mapping-set": [3, (d, [path, pid, m], o) => { saveData(path, setWbsMapping(d, pid, readJson(m)), undefined, { mine: o.mine }); out({ ok: true }); }],
};

const { mine, rest: minefree } = takeMineOrExit(process.argv.slice(2));
const { data: dataArg, rest: argv } = takeData(minefree);
const take = (flag) => { const i = argv.indexOf(flag); if (i < 0) return undefined; const v = argv[i + 1] ?? null; argv.splice(i, 2); return v; }; // 無ければ undefined、値が無ければ null
const planKeyArg = take("--plan-key");
if (planKeyArg === null) usage(); // 値の取り損ねで、照合を黙って省かない
const opts = { mine, source: take("--source") ?? null, planKey: planKeyArg ?? null }; // source: wbs-apply の取り込み記録に残す、取り込んだファイル名
const [cmd, ...args] = argv;
if (cmd === "fetched-remove") { // data.json を読まない
  if (args.length !== 1) usage();
  try { removeFetched(args[0]); out({ ok: true }); } catch (e) { console.error(e.message); process.exit(1); }
  process.exit(0);
}
const spec = COMMANDS[cmd];
if (!spec || args.length < spec[0]) usage();
if (cmd.startsWith("calendar-") && !(isDate(args[2]) && isDate(args[3]))) usage();
try {
  const data = readData(args[0], opts.mine);
  if (cmd.startsWith("calendar-")) { // 除外の設定は、読み込んだデータの settings（個人ファイル。設定タブで直す）から読む。MCP の指定（server・listTool）は project-lens-mcp.json から
    const home = pickHome(dataArg);
    const mcpCalendar = home ? readMcpConfig(home).calendar : undefined;
    const errors = mcpCalendar ? validateMcpConfig({ calendar: mcpCalendar }) : [];
    if (errors.length) throw new Error(`project-lens-mcp.json の指定が正しくありません: ${errors.join(" / ")}`);
    const filters = calendarFilters(data, mcpCalendar);
    if (filters.errors.length) throw new Error(`予定表の取り込みの除外設定が正しくありません（設定タブの「予定表の取り込み」で直せます）: ${filters.errors.join(" / ")}`);
    opts.calendar = filters.cfg;
    opts.legacyWarnings = filters.legacy.length ? [`project-lens-mcp.json の ${filters.legacy.join("・")} は読みません。設定タブの「予定表の取り込み」へ移してください（移したら、project-lens-mcp.json の該当の項目は消してかまいません）`] : [];
  }
  spec[1](data, args, opts);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
