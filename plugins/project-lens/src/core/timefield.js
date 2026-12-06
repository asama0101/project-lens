// 入力欄の時刻の部品の純関数（開始・長さ・終了の連動、期限のボタンの日付）。画面は持たない。
import { addDays, weekday, toMin, toHHMM, isTime } from "./dates.js";
import { MIN_LEN, LAST_END } from "./sessions.js";

export const LEN_CHIPS = [15, 30, 45, 60, 90, 120];

const MSG = {
  start: "開始は「9:30」のように入れてください",
  end: "終了は「9:30」のように入れてください",
  len: "長さは「90」「1:30」「1.5h」のように入れてください",
  after: "終了は、開始より後にしてください",
  over: `終了は ${toHHMM(LAST_END)} までにしてください`,
  short: `長さは ${MIN_LEN} 分以上にしてください`,
};

/** "9:30"・"09:30"・"930"・"0930"（全角の「９：３０」「０９３０」も）→ "09:30"。それ以外は null */
export function parseClock(text) {
  const s = String(text).normalize("NFKC").trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(s) ?? /^(\d{1,2})(\d{2})$/.exec(s);
  if (!m) return null;
  const t = `${m[1].padStart(2, "0")}:${m[2]}`;
  return isTime(t) ? t : null;
}

/** "90"・"1:30"・"1.5h" → 分。0 以下・数でないものは null（15 分未満の検査はしない） */
export function parseLength(text) {
  const s = String(text).normalize("NFKC").trim();
  let min = null;
  let m;
  if ((m = /^(\d+)$/.exec(s))) min = +m[1];
  else if ((m = /^(\d+):([0-5]\d)$/.exec(s))) min = +m[1] * 60 + +m[2];
  else if ((m = /^(\d+(?:\.\d+)?)h$/i.exec(s))) min = Math.round(+m[1] * 60);
  return min > 0 ? min : null;
}

/** 長さを 15 分刻みで上下する。下は 15 分まで */
export function stepLength(len, dir) {
  return dir > 0 ? (Math.floor(len / 15) + 1) * 15 : Math.max(15, (Math.ceil(len / 15) - 1) * 15);
}

/** state = { start, len, end }（文字列）。edited の欄を直したあとの、ほかの欄の値と error を返す */
export function relink(state, edited) {
  const out = { ...state, error: null };
  const start = parseClock(state.start);
  const len = parseLength(state.len);
  // 開始 + 長さ → 終了。23:59 を超えるときは終了を変えない
  const setEnd = () => {
    const e = toMin(start) + len;
    if (e > LAST_END) out.error = MSG.over;
    else out.end = toHHMM(e);
  };
  if (edited === "start") {
    if (!start) out.error = MSG.start;
    else if (len) setEnd();
  } else if (edited === "len") {
    if (!len) out.error = MSG.len;
    else if (len < MIN_LEN) out.error = MSG.short;
    else if (start) setEnd();
  } else {
    const end = parseClock(state.end);
    if (!end) out.error = MSG.end;
    else if (start) {
      const d = toMin(end) - toMin(start);
      if (d <= 0) out.error = MSG.after;
      else {
        out.len = String(d);
        if (d < MIN_LEN) out.error = MSG.short;
      }
    }
  }
  return out;
}

/** 期限のボタンの日付。friday は今日より後の最初の金曜、nextTuesday は次の月曜（今日より後）の翌日 */
export function quickDates(todayDate) {
  const after = (wd) => addDays(todayDate, ((wd - weekday(todayDate) + 6) % 7) + 1);
  return { today: todayDate, tomorrow: addDays(todayDate, 1), friday: after(5), nextTuesday: addDays(after(1), 1) };
}
