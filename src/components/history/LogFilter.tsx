import Form from "next/form";
import Link from "next/link";
import { HISTORY_DEFAULT_DAYS, HISTORY_PERIOD_MAX_DAYS } from "@/config/limits";
import { STOCK_TYPE_LABEL } from "@/components/history/HistoryTables";
import type { StockLogType } from "@/lib/history";

type Props = {
  tab: "stock" | "edit";
  type?: StockLogType;
  from: string;
  to: string;
  /** 日本時間の今日。未来の日付を選べないようにする */
  today: string;
  error?: string;
};

const input = "mt-1 block rounded border border-gray-300 bg-white px-3 py-2 text-sm";

/**
 * 区分と期間の絞り込み(3-17、3-18)。送信すると、条件が URL に入る。
 * page を送らないので、条件を変えると1ページ目に戻る。
 */
export default function LogFilter({ tab, type, from, to, today, error }: Props) {
  return (
    // 入力の誤りは、ブラウザの英語まじりの表示ではなく、サーバーで判定した日本語で出す
    <Form action="/logs" noValidate className="space-y-2">
      <input type="hidden" name="tab" value={tab} />
      <div className="flex flex-wrap items-end gap-3">
        {tab === "stock" && (
          <label className="text-sm">
            区分
            <select name="type" defaultValue={type ?? ""} className={input}>
              <option value="">すべて</option>
              {Object.entries(STOCK_TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm">
          開始日
          <input type="date" name="from" defaultValue={from} max={today} className={input} />
        </label>
        <label className="text-sm">
          終了日
          <input type="date" name="to" defaultValue={to} max={today} className={input} />
        </label>
        <button type="submit" className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white">
          絞り込む
        </button>
        <Link href={`/logs?tab=${tab}`} className="py-2 text-sm text-blue-700 underline">
          条件を解除
        </Link>
      </div>
      <p className="text-xs text-gray-500">
        期間は{HISTORY_PERIOD_MAX_DAYS}日以内で指定できます。最初は今日までの{HISTORY_DEFAULT_DAYS}日間を表示します。
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </Form>
  );
}
