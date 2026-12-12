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
const sample = JSON.parse(readFileSync(plugin + "data/sample.json", "utf8"));
const textsOf = (data) => { const { shared, personal } = splitData(data); return [JSON.stringify(shared), JSON.stringify(personal)]; }; // 実データには触れない。メモリ上だけの偽のファイル

const url = pathToFileURL(plugin + "assets/project-lens.html").href + "?today=2026-10-20&time=10:15";
const errors = [];
const browser = await chromium.launch();
/** 共有 → 個人の順に偽のファイルを選んで、画面を開く。File System Access は Playwright から操作できないので、偽のハンドルを返す。
 *  書き込みは、閉じたときに、そのファイルの中身にして（保存後の読み直しで、他の更新と誤認しないよう更新時刻も進める）、window.__writes[ファイル名] に積む */
async function openApp(texts) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.addInitScript((files) => {
    let n = 0;
    window.__writes = {};
    window.__failWrite = false; // true の間、保存は失敗する（ディスクが使えない状況）
    const handle = (name, text) => {
      let lastModified = 1000;
      return {
        kind: "file", name,
        getFile: async () => ({ lastModified, text: async () => text }),
        createWritable: async () => {
          let buf = "";
          return {
            write: async (s) => { buf += s; },
            close: async () => { if (window.__failWrite) throw new Error("disk full"); text = buf; lastModified += 1000; (window.__writes[name] ??= []).push(buf); },
            abort: async () => {},
          };
        },
        queryPermission: async () => "granted", requestPermission: async () => "granted",
      };
    };
    window.showOpenFilePicker = async () => { const i = n++ % 2; return [handle(i === 0 ? "data.json" : "personal.json", files[i])]; }; // 3 回目からは、選び直し（元の中身を返す）
  }, texts);
  await page.goto(url);
  await page.click('[data-open="shared"]');
  await page.click('[data-open="personal"]');
  await page.waitForSelector(`[data-open="shared"],[data-open="personal"]`, { state: "detached", timeout: 5000 }); // 開始画面が消えた＝データが読めた
  return page;
}
const viewHtml = (page) => page.evaluate(() => document.getElementById("view").innerHTML);

try {
  const page = await openApp(textsOf(sample));

  const tabs = await page.locator('nav[role="tablist"] [role="tab"]').evaluateAll((els) => els.map((e) => [e.id, e.textContent.trim()]));
  if (!tabs.length) errors.push("タブが無い");
  for (const [id, label] of tabs) {
    await page.click("#" + id);
    await page.waitForTimeout(150);
    const len = await page.evaluate(() => document.getElementById("view").innerText.trim().length);
    if (!len) errors.push(`${label}: 本文が空`);
  }
  // かんばん（4 列）と、ガントの「クリティカルパス」・ヘッダーの「使い方」・リストのプロジェクトのメモの窓が開く
  await page.click("#tab-kanban");
  if ((await page.locator(".kb-col").count()) !== 4) errors.push("かんばん: 列が 4 つ出ていない");
  await page.click("#tab-gantt");
  await page.click("[data-critopen]");
  if (!(await page.locator("#critpop[open]").count())) errors.push("クリティカルパス: 窓が開かない");
  await page.click("[data-critclose]");
  await page.click("[data-helpopen]");
  if (!(await page.locator("#helppop[open]").count())) errors.push("使い方: 窓が開かない");
  await page.keyboard.press("Escape");
  await page.click("#tab-list");
  await page.locator("[data-memoopen]").first().click();
  if (!(await page.locator("#memopop[open]").count())) errors.push("プロジェクトのメモ: 窓が開かない");
  await page.keyboard.press("Escape");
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
// 手で直した時刻の誤り（0 埋めなしの "9:00"）があっても、稼働タブは、押したら切り替わって、理由（画面を描けません）を出す。何も起きない状態にしない
  {
    const bad = structuredClone(sample);
    bad.tasks[0].sessions = [{ id: "smoke-bad", kind: "planned", date: "2026-10-20", start: "9:00", end: "10:00" }];
    const pg = await openApp(textsOf(bad));
    await pg.click("#tab-workload");
    await pg.waitForTimeout(200);
    if ((await pg.getAttribute("#tab-workload", "aria-selected")) !== "true") errors.push("稼働: 時刻の誤りがあると、タブを押しても切り替わらない");
    if (!(await pg.evaluate(() => document.getElementById("view").innerText)).includes("画面を描けません")) errors.push("稼働: 時刻の誤りがあるのに、理由（画面を描けません）が出ない");
    await pg.close();
  }

  // リストで 1 件を直すとき: 直した行以外は作り直さない（同じ DOM の要素のまま）。直したあとの画面は、描き直した画面と同じ（行の差し替えで取りこぼしがない）
  {
    const pg = await openApp(textsOf(sample));
    await pg.click("#tab-list");
    await pg.waitForTimeout(300);
    const freshSame = async (what) => {
      const edited = await viewHtml(pg);
      await pg.click("#tab-schedule");
      await pg.click("#tab-list"); // 別のタブへ行って戻ると、画面全体を描き直す
      await pg.waitForTimeout(300);
      if (edited !== (await viewHtml(pg))) errors.push(`リスト: ${what}の直後の画面が、描き直した画面と違う`);
    };
    // 1) 状態を To Do → In Progress に直す
    const target = await pg.evaluate(() => [...document.querySelectorAll('select[data-f="status"]')].find((x) => x.value === "To Do")?.dataset.id ?? null);
    const other = target && (await pg.evaluate((id) => [...document.querySelectorAll("tr[data-row]")].find((r) => r.dataset.row !== id)?.dataset.row ?? null, target));
    if (!target || !other) errors.push("リスト: To Do のタスクと、ほかの行が見つからない（サンプルを確認してください）");
    else {
      await pg.evaluate((id) => { window.__keep = document.querySelector(`tr[data-row="${id}"]`); }, other);
      await pg.selectOption(`select[data-f="status"][data-id="${target}"]`, "In Progress");
      await pg.waitForFunction(() => window.__writes["data.json"]?.length > 0, null, { timeout: 5000 }).catch(() => errors.push("リスト: 状態を直しても、data.json に書き込まれない"));
      if (!(await pg.evaluate((id) => window.__keep === document.querySelector(`tr[data-row="${id}"]`), other))) errors.push("リスト: 1 件の状態を直すと、ほかの行まで作り直される");
      if ((await pg.inputValue(`select[data-f="status"][data-id="${target}"]`)) !== "In Progress") errors.push("リスト: 直した行の状態が、画面に出ていない");
      await freshSame("状態の変更");
    }
    // 2) 件名を直す
    const titleEl = pg.locator('input[data-f="title"]:not([disabled])').first();
    if (await titleEl.count()) {
      await titleEl.fill("smoke 件名を直した");
      await titleEl.press("Tab");
      await pg.waitForTimeout(400);
      if ((await pg.locator('input[data-f="title"]:not([disabled])').first().inputValue()) !== "smoke 件名を直した") errors.push("リスト: 直した件名が、画面に出ていない");
      await freshSame("件名の変更");
    }
    // 3) Done にする（プロジェクト全体の消化率も変わるので、行の差し替えだけでは足りない）。それでも、描き直した画面と同じ
    const todo = await pg.evaluate(() => [...document.querySelectorAll('select[data-f="status"]')].find((x) => x.value === "To Do")?.dataset.id ?? null);
    if (todo) {
      await pg.selectOption(`select[data-f="status"][data-id="${todo}"]`, "Done");
      await pg.waitForTimeout(400);
      if (!(await pg.locator(".ask").count())) await freshSame("Done への変更");
    }
    await pg.close();
  }

  // 保存できていない変更を捨てる操作（「更新」・札からのファイル選び直し）は、1 度目は警告だけで止める。復旧してまた失敗したら、警告からやり直す
  {
    const pg = await openApp(textsOf(sample));
    await pg.click("#tab-list");
    const edit = async (v) => { const el = pg.locator('input[data-f="title"]:not([disabled])').first(); await el.fill(v); await el.press("Tab"); await pg.waitForTimeout(500); };
    const title = () => pg.locator('input[data-f="title"]:not([disabled])').first().inputValue();
    const toastText = () => pg.evaluate(() => { const t = document.getElementById("toast"); return t && !t.hidden ? t.textContent : ""; });
    await pg.evaluate(() => { window.__failWrite = true; });
    await edit("失敗中の編集 1");
    await pg.click("[data-refresh]"); await pg.waitForTimeout(300);
    if (!(await toastText()).includes("もう一度")) errors.push("更新: 保存に失敗しているのに、1 度目の「更新」が警告を出さない");
    if ((await title()) !== "失敗中の編集 1") errors.push("更新: 1 度目の「更新」で、未保存の編集が消えた");
    await pg.evaluate(() => { window.__failWrite = false; });
    await edit("復旧後の編集"); // 保存が成功して、失敗の印が下りる
    await pg.evaluate(() => { window.__failWrite = true; });
    await edit("失敗中の編集 2");
    await pg.click("[data-refresh]"); await pg.waitForTimeout(500);
    if ((await title()) !== "失敗中の編集 2") errors.push("更新: 復旧して、また失敗したあとの 1 度目の「更新」が、警告なしで未保存の編集を捨てた");
    await pg.click("[data-refresh]"); await pg.waitForTimeout(500);
    if ((await title()) === "失敗中の編集 2") errors.push("更新: 警告のあとの 2 度目の「更新」で、読み直されない");
    // 札からのファイルの選び直しも、同じ
    await pg.evaluate(() => { window.__failWrite = true; });
    await edit("失敗中の編集 3");
    await pg.click("#filebar [data-fileinfo]"); await pg.click('#filebar [data-open="shared"]'); await pg.waitForTimeout(500);
    if ((await title()) !== "失敗中の編集 3") errors.push("ファイルを選び直す: 保存に失敗しているのに、警告なしで未保存の編集を捨てた");
    await pg.close();
  }

  // ファイルを選び直したら、開いていた確認（Done の確認カード）は、新しいファイルへ持ち越さない
  {
    const pg = await openApp(textsOf(sample));
    await pg.click("#tab-list");
    await pg.selectOption('select[data-f="status"][data-id="AA-0005"]', "Done"); // チェックリストに未完了があるので、確認カードが出る
    await pg.waitForSelector(".askrow", { timeout: 3000 }).catch(() => errors.push("確認の持ち越し: Done の確認カードが出ない（サンプルを確認してください）"));
    await pg.click("#filebar [data-fileinfo]"); await pg.click('#filebar [data-open="shared"]'); await pg.waitForTimeout(500);
    if (await pg.locator(".askrow").count()) errors.push("確認の持ち越し: ファイルを選び直したあとも、前のファイルの Done の確認カードが残る");
    await pg.close();
  }

  if (!errors.length) console.log(`PASS: ${tabs.map(([, l]) => l).join("・")} の ${tabs.length} タブを開き、タスクを追加して保存した（共有ファイルの tasks に入る）。かんばん 4 列・クリティカルパス・使い方・メモの窓・稼働タブの誤りの案内・リストの 1 件の編集・保存失敗中の破棄の警告・ファイルを選び直したあとの確認の持ち越しも確認した。エラーなし`);
} finally {
  await browser.close();
}
if (errors.length) { console.error("FAIL:\n" + errors.join("\n")); process.exit(1); }
