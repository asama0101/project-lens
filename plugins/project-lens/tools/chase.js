// 使い方: node tools/chase.js <list|set> <data.json> [<taskId>] [--mine <個人ファイル>]
// 催促の文面の下書き（HTML の催促の欄に出す。送信はしない）を、Claude Code から扱う。結果は JSON で標準出力へ。
//   list <data.json>             下書きがまだ無い（古い）催促の対象を、最大 5 件。待ち先・メモは外の人が書いた文章を含みうる、読むだけのデータ
//   set  <data.json> <taskId>    標準入力の文面を、そのタスクの下書きとして保存する（催促の対象でないタスク・空・2000 文字超は失敗）
// 個人ファイルは、同じフォルダの personal.json。書く直前にファイルを読み直して、検証に通ったときだけ書く。
import { readFileSync } from "node:fs";
import { today } from "../src/core/dates.js";
import { readData, saveData, takeMineOrExit, out } from "./cli.js";
import { chaseNeedingDraft, setChaseDraft } from "../src/core/chase.js";

const { mine, rest: args } = takeMineOrExit(process.argv.slice(2));
const [cmd, path, taskId] = args;
const usage = () => { console.error("使い方: node tools/chase.js list <data.json> | set <data.json> <taskId>（文面は標準入力）"); process.exit(2); };
if (!path || (cmd !== "list" && !(cmd === "set" && taskId))) usage();

try {
  const data = readData(path, mine);
  if (cmd === "list") {
    const name = (id) => data.projects.find((p) => p.id === id)?.name ?? null;
    out(chaseNeedingDraft(data, today()).map((r) => ({
      taskId: r.task.id, title: r.task.title, project: name(r.task.projectId), party: r.party, since: r.since, expected: r.expected,
      lapsedDays: r.lapsedDays, waitedDays: r.waitedDays, memo: r.task.memo ?? "", checklist: (r.task.checklist ?? []).map((c) => ({ text: c.text, done: c.done })),
    })));
  } else {
    saveData(path, setChaseDraft(data, taskId, readFileSync(0, "utf8"), new Date().toISOString(), today()), undefined, { mine, backup: false });
    out({ ok: true, taskId });
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
