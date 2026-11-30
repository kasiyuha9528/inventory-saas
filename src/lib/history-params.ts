// 履歴の画面で、URL の値を読むための処理
import { HISTORY_DEFAULT_DAYS, HISTORY_PERIOD_MAX_DAYS } from "@/config/limits";
import type { StockLogType } from "@/lib/history";

type Param = string | string[] | undefined;

const one = (value: Param) => (typeof value === "string" ? value : "");

/** ページ番号。正しくない値は1ページ目にする */
export function parsePage(value: Param): number {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

const STOCK_TYPES: readonly StockLogType[] = ["initial", "inbound", "outbound", "adjustment"];

export const parseStockType = (value: Param): StockLogType | undefined =>
  STOCK_TYPES.find((type) => type === one(value));

/** YYYY-MM-DD の実在する日付だけを受け付ける。正しくなければ空文字(指定なし) */
export function parseDate(value: Param): string {
  const text = one(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const time = Date.parse(`${text}T00:00:00Z`);
  // 2月30日のような日付は、別の日にずれるので取り除く
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text) ? text : "";
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** 日本時間の、その日の0時 */
const startOfDay = (date: string) => Date.parse(`${date}T00:00:00+09:00`);

/** 日本時間の今日(YYYY-MM-DD) */
export const todayInJapan = (now = new Date()) =>
  new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** 日付(YYYY-MM-DD)を days 日ずらす */
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** 開始日と終了日を含めた日数 */
const countDays = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1;

/** 期間の指定がないときに表示する、今日を含む直近の期間 */
export const defaultPeriod = (today: string) => ({
  from: addDays(today, -(HISTORY_DEFAULT_DAYS - 1)),
  to: today,
});

/** 期間の誤り(3-17)。正しければ undefined */
export function periodError(from: string, to: string, today: string): string | undefined {
  if (!from || !to) return "開始日と終了日を入力してください。";
  if (from > to) return "開始日が終了日より後になっています。";
  if (to > today) return "未来の日付は指定できません。";
  if (countDays(from, to) > HISTORY_PERIOD_MAX_DAYS) {
    return `期間は${HISTORY_PERIOD_MAX_DAYS}日以内で指定してください。`;
  }
  return undefined;
}

/** 開始日と終了日を、DB で比べる日時にする。終了日は、その日の終わりまで含める */
export function toPeriod(from: string, to: string) {
  return {
    since: from ? new Date(startOfDay(from)).toISOString() : undefined,
    before: to ? new Date(startOfDay(to) + DAY_MS).toISOString() : undefined,
  };
}
