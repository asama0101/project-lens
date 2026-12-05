// 実ブラウザの確認: ビルド済みの HTML にサンプルデータを読み込み、全タブを開いて、描画とコンソールのエラーを見る。
// `npm test` には含めない（Playwright が要る）。実行: node scripts/smoke.mjs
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
  // File System Access は Playwright から操作できないので、共有 → 個人の順に選ぶ偽のハンドルを返す
  await page.addInitScript((files) => {
    let n = 0;
    const handle = (name, text) => ({
      kind: "file", name,
      getFile: async () => ({ lastModified: 1000, text: async () => text }),
      createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }),
      queryPermission: async () => "granted", requestPermission: async () => "granted",
    });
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
  if (!errors.length) console.log(`PASS: ${tabs.map(([, l]) => l).join("・")} の ${tabs.length} タブを開き、エラーなし`);
} finally {
  await browser.close();
}
if (errors.length) { console.error("FAIL:\n" + errors.join("\n")); process.exit(1); }
