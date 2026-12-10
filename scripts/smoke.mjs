// 実ブラウザの確認: ビルド済みの HTML にサンプルデータを読み込み、全タブを開いて、描画とコンソールのエラーを見る。そのあと、タスクを追加して、保存された内容を見る。
// `npm test` には含めない（Playwright が要る。CI は、別の手順で動かす）。実行: node scripts/smoke.mjs
// Playwright が無いときは、終了コード 2。画面が壊れていた・エラーが出たときは、終了コード 1。
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { splitData } from "../plugins/project-lens/src/core/split.js";

let chromium;
try { ({ chromium } = await import("playwright")); } catch {
  console.error("Playwright が見つかりません。`npm i --no-save playwright` と `npx playwright install chromium` を実行してください。");
  process.exit(2);
}

const plugin = fileURLToPath(new URL("../plugins/project-lens/", import.meta.url));
const { shared, personal } = splitData(JSON.parse(readFileSync(plugin + "data/sample.json", "utf8")));
const texts = [JSON.stringify(shared), JSON.stringify(personal)]; // 実データには触れない。メモリ上だけの偽のファイル

const url = pathToFileURL(plugin + "assets/project-lens.html").href + "?today=2026-10-20&time=10:15";
const errors = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  // File System Access は Playwright から操作できないので、共有 → 個人の順に選ぶ偽のハンドルを返す。
  // 書き込みは、閉じたときに、そのファイルの中身にして（保存後の読み直しで、他の更新と誤認しないよう更新時刻も進める）、window.__writes[ファイル名] に全文を足す
  await page.addInitScript((files) => {
    let n = 0;
    window.__writes = {};
    const handle = (name, text) => {
      let lastModified = 1000;
      return {
        kind: "file", name,
        getFile: async () => ({ lastModified, text: async () => text }),
        createWritable: async () => {
          let buf = "";
          return {
            write: async (s) => { buf += s; },
            close: async () => { text = buf; lastModified += 1000; (window.__writes[name] ??= []).push(buf); },
            abort: async () => {},
          };
        },
        queryPermission: async () => "granted", requestPermission: async () => "granted",
      };
    };
    window.showOpenFilePicker = async () => [handle(n === 0 ? "data.json" : "personal.json", files[n++])];
  }, texts);
  await page.goto(url);
  await page.click('[data-open="shared"]');
  await page.click('[data-open="personal"]');
  await page.waitForSelector(`[data-open="shared"],[data-open="personal"]`, { state: "detached", timeout: 5000 }); // 開始画面が消えた＝データが読めた

  const tabs = await page.locator('nav[role="tablist"] [role="tab"]').evaluateAll((els) => els.map((e) => [e.id, e.textContent.trim()]));
  if (!tabs.length) errors.push("タブが無い");
  for (const [id, label] of tabs) {
    await page.click("#" + id);
    await page.waitForTimeout(150);
    const len = await page.evaluate(() => document.getElementById("view").innerText.trim().length);
    if (!len) errors.push(`${label}: 本文が空`);
  }
  // 保存の流れ: タスクを追加すると、書き込まれた data.json（共有）に入る。personal.json（個人）には入らない
  const TITLE = "smoke 追加タスク";
  await page.click("[data-addmenu]");
  await page.click('[data-addpop="task"]');
  await page.fill('[data-ap="title"]', TITLE);
  await page.fill('[data-ap="due"]', "2026-10-30");
  await page.click('[data-ap-submit="close"]');
  const lastWrite = (name) => page.evaluate((n) => window.__writes[n]?.at(-1) ?? null, name);
  let sharedText = null;
  try {
    await page.waitForFunction(() => window.__writes["data.json"]?.length > 0, null, { timeout: 5000 });
    sharedText = await lastWrite("data.json");
  } catch { errors.push("保存: タスクを追加しても、data.json に書き込まれない"); }
  const parsed = (text) => { try { return JSON.parse(text); } catch { return null; } };
  if (sharedText !== null && !parsed(sharedText)?.tasks?.some((t) => t.title === TITLE)) errors.push("保存: 書き込まれた data.json に、追加したタスクがない（空か、JSON として読めない場合を含む）");
  const personalText = await lastWrite("personal.json");
  // 個人ファイルの依頼（inbox）には、追加したタスクの件名が文として入る（プロジェクト候補の提案の依頼）。タスクそのもの（tasks）が入っていないことを見る
  if (personalText !== null && parsed(personalText)?.tasks?.some((t) => t.title === TITLE)) errors.push("保存: 追加したタスクが、個人ファイルの tasks に入っている");
  if (!errors.length) console.log(`PASS: ${tabs.map(([, l]) => l).join("・")} の ${tabs.length} タブを開き、タスクを追加して保存した（共有ファイルの tasks に入る）。エラーなし`);
} finally {
  await browser.close();
}
if (errors.length) { console.error("FAIL:\n" + errors.join("\n")); process.exit(1); }
