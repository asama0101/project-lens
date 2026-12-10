// リストで 1 件を直したとき、画面全体を作り直さず、直した行（<tr>）だけを差し替える。
// 全体を作り直すと、タスクの数に比例して遅い（600 件で約 1 秒、2100 件で約 3.5 秒。時間の大半は、ブラウザの描画）。
// HTML の文字列を <tr の境で切って、新旧を比べる。行以外が違う・行の数が変わるときは null を返し、呼び出し側が全体を作り直す（結果は同じ）。

/** 新旧の HTML から、差し替える行の { at（画面の中の <tr の通し番号。0 始まり）, html（新しい行）} の配列を返す。差し替えなし＝空の配列。
 *  null: 行だけの違いではない（行の前の部分・行の後ろの部分が違う、行の数が変わる）。行の後ろ＝最後の </tr> から次の <tr までの、表の終わりや次の見出しなど */
export function rowPatches(oldHtml, newHtml) {
  const split = (h) => h.split(/(?=<tr[\s>])/);
  const a = split(oldHtml), b = split(newHtml);
  if (a.length !== b.length || a[0] !== b[0]) return null;
  const patches = [];
  for (let i = 1; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    const endA = a[i].lastIndexOf("</tr>") + 5, endB = b[i].lastIndexOf("</tr>") + 5;
    if (endA < 5 || endB < 5 || a[i].slice(endA) !== b[i].slice(endB)) return null;
    patches.push({ at: i - 1, html: b[i].slice(0, endB) });
  }
  return patches;
}

/** patches を root の中の <tr> に当てる。行が見つからない・作れないときは、何も変えずに false */
export function applyRowPatches(root, patches) {
  const rows = root.querySelectorAll("tr");
  const fresh = patches.map(({ html }) => {
    const t = document.createElement("template");
    t.innerHTML = `<table><tbody>${html}</tbody></table>`;
    return t.content.querySelector("tr");
  });
  if (patches.some((p, i) => !rows[p.at] || !fresh[i])) return false;
  patches.forEach((p, i) => rows[p.at].replaceWith(fresh[i]));
  return true;
}
