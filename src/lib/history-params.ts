// 履歴の画面で、URL の値を読むための処理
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

export const PERIOD_ERROR = "開始日が終了日より後になっています。";

export const isPeriodReversed = (from: string, to: string) => Boolean(from && to && from > to);

/** 開始日と終了日を、DB で比べる日時にする。終了日は、その日の終わりまで含める */
export function toPeriod(from: string, to: string) {
  return {
    since: from ? new Date(startOfDay(from)).toISOString() : undefined,
    before: to ? new Date(startOfDay(to) + DAY_MS).toISOString() : undefined,
  };
}
