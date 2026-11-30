import Link from "next/link";
import { Suspense } from "react";
import { EditLogTable, StockLogTable } from "@/components/history/HistoryTables";
import LogFilter from "@/components/history/LogFilter";
import Pager from "@/components/history/Pager";
import { getAppContext } from "@/lib/auth";
import { getStoreEditLogs, getStoreStockLogs, type StockLogType } from "@/lib/history";
import {
  defaultPeriod,
  parseDate,
  parsePage,
  parseStockType,
  periodError,
  todayInJapan,
  toPeriod,
} from "@/lib/history-params";

type Props = PageProps<"/logs">;
type Tab = "stock" | "edit";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "stock", label: "在庫履歴" },
  { tab: "edit", label: "編集履歴" },
];

export default function LogsPage({ searchParams }: Props) {
  return (
    <section className="space-y-4">
      <h1 className="text-lg font-bold">履歴一覧</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
        <Logs searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

type Conditions = { tab: Tab; type?: StockLogType; from: string; to: string };

/** 条件を保ったまま開くアドレスを作る。空の条件は付けない */
function logsHref({ tab, type, from, to }: Conditions, page = 1) {
  const params = new URLSearchParams({ tab });
  if (type) params.set("type", type);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (page > 1) params.set("page", String(page));
  return `/logs?${params}`;
}

async function Logs({ searchParams }: Pick<Props, "searchParams">) {
  const [{ current }, query] = await Promise.all([getAppContext(), searchParams]);
  // 所属がない場合は、レイアウトが店舗の作成・参加の画面を出す
  if (!current) return null;

  const tab: Tab = query.tab === "edit" ? "edit" : "stock";
  const today = todayInJapan();
  // 期間の指定がない(開いたとき・「条件を解除」)ときは、直近の期間を表示する
  const specified = query.from !== undefined || query.to !== undefined;
  const period = specified
    ? { from: parseDate(query.from), to: parseDate(query.to) }
    : defaultPeriod(today);
  const conditions: Conditions = {
    tab,
    type: tab === "stock" ? parseStockType(query.type) : undefined,
    ...period,
  };
  const { from, to } = conditions;
  const error = periodError(from, to, today);

  return (
    <div className="space-y-4">
      <nav aria-label="履歴の種類" className="flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <Link
            key={t.tab}
            // タブを切り替えると、期間は引き継ぎ、区分とページは最初に戻す
            href={logsHref({ tab: t.tab, from, to })}
            aria-current={t.tab === tab ? "page" : undefined}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${
              t.tab === tab
                ? "border-gray-900 font-semibold"
                : "border-transparent text-gray-600 hover:text-gray-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {/* URL や店舗が変わったら作り直して、入力欄を今の条件に合わせる */}
      <LogFilter
        key={`${current.storeId}|${logsHref(conditions)}`}
        {...conditions}
        today={today}
        error={error}
      />

      {!error && (
        <Results storeId={current.storeId} conditions={conditions} page={parsePage(query.page)} />
      )}
    </div>
  );
}

async function Results({
  storeId,
  conditions,
  page,
}: {
  storeId: string;
  conditions: Conditions;
  page: number;
}) {
  const { tab, type, from, to } = conditions;
  const period = toPeriod(from, to);
  const emptyMessage = "条件に一致する履歴はありません。";

  if (tab === "edit") {
    const logs = await getStoreEditLogs(storeId, page, period);
    return (
      <>
        <EditLogTable logs={logs.rows} emptyMessage={emptyMessage} />
        <Pager
          label="編集履歴"
          page={logs.page}
          totalPages={logs.totalPages}
          hrefFor={(p) => logsHref(conditions, p)}
        />
      </>
    );
  }

  const logs = await getStoreStockLogs(storeId, page, { ...period, type });
  return (
    <>
      <StockLogTable logs={logs.rows} emptyMessage={emptyMessage} />
      <Pager
        label="在庫履歴"
        page={logs.page}
        totalPages={logs.totalPages}
        hrefFor={(p) => logsHref(conditions, p)}
      />
    </>
  );
}
