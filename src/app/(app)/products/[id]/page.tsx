import Link from "next/link";
import { Suspense } from "react";
import { switchStoreToProduct } from "@/app/(app)/store-actions";
import AdjustStockForm from "@/components/AdjustStockForm";
import DeleteProductButton from "@/components/DeleteProductButton";
import { EditLogTable, StockLogTable } from "@/components/history/HistoryTables";
import Pager from "@/components/history/Pager";
import { EditProductForm } from "@/components/ProductForm";
import StatusBadge from "@/components/StatusBadge";
import { getAppContext } from "@/lib/auth";
import { getProductEditLogs, getProductStockLogs } from "@/lib/history";
import { parsePage } from "@/lib/history-params";
import { getProduct } from "@/lib/products";

type Props = PageProps<"/products/[id]">;

export default function ProductPage(props: Props) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <ProductDetail {...props} />
    </Suspense>
  );
}

const backLink = (
  <Link href="/products" className="text-sm text-blue-700 underline">
    ← 商品一覧に戻る
  </Link>
);

const card = "rounded-lg border border-gray-200 bg-white p-4";

async function ProductDetail({ params, searchParams }: Props) {
  const [{ id }, query, ctx] = await Promise.all([params, searchParams, getAppContext()]);
  const { current } = ctx;
  if (!current) return null;

  const product = await getProduct(id);
  if (!product) {
    return (
      <section className="space-y-3">
        {backLink}
        <p className="text-sm">商品が見つかりません。</p>
      </section>
    );
  }

  // 別の所属店舗の商品は、表示中の店舗・権限と食い違わないように、切り替えてから開く
  if (product.storeId !== current.storeId) {
    const other = ctx.memberships.find((m) => m.storeId === product.storeId);
    return (
      <section className="space-y-3">
        {backLink}
        {other ? (
          <>
            <p className="text-sm">この商品は「{other.storeName}」の商品です。</p>
            <form action={switchStoreToProduct.bind(null, other.storeId, product.id)}>
              <button type="submit" className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white">
                「{other.storeName}」に切り替えて開く
              </button>
            </form>
          </>
        ) : (
          <p className="text-sm">商品が見つかりません。</p>
        )}
      </section>
    );
  }

  const stockPage = parsePage(query.stockPage);
  const editPage = parsePage(query.editPage);
  const [stockLogs, editLogs] = await Promise.all([
    getProductStockLogs(product.id, stockPage),
    getProductEditLogs(product.id, editPage),
  ]);

  const deleted = product.deletedAt !== null;
  const hasEditPermission = current.role === "owner" || current.canEditProducts;
  const canEdit = !deleted && hasEditPermission;

  return (
    <section className="space-y-5">
      {backLink}

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="break-all text-lg font-bold">
          {product.name}
          {deleted && "（削除済み）"}
        </h1>
        {!deleted && <StatusBadge stock={product.stock} threshold={product.threshold} />}
      </div>

      {query.notice === "created" && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-900">
          商品を登録しました。
        </p>
      )}
      {deleted && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          この商品は削除されています。内容と履歴の確認だけができます。
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}>
          <h2 className="mb-3 text-sm font-semibold">商品情報</h2>
          <EditProductForm
            key={product.id}
            product={product}
            canEdit={canEdit}
            readOnlyReason={
              !deleted && !hasEditPermission ? "商品情報を編集する権限がありません。" : undefined
            }
          />
        </div>
        <div className="space-y-4">
          <div className={card}>
            <h2 className="mb-2 text-sm font-semibold">現在の在庫数</h2>
            <p className="text-3xl font-bold tabular-nums">{product.stock.toLocaleString("ja-JP")}</p>
            <p className="mt-2 text-xs text-gray-500">在庫数は、入庫・出庫・棚卸しでだけ変わります。</p>
          </div>
          {/* 棚卸しは全員が使える。削除した商品には出さない */}
          {!deleted && (
            <div className={card}>
              <h2 className="mb-3 text-sm font-semibold">棚卸し（在庫数の調整）</h2>
              <AdjustStockForm key={product.id} productId={product.id} stock={product.stock} />
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold">この商品の在庫履歴</h2>
        <StockLogTable logs={stockLogs.rows} />
        <Pager
          label="在庫履歴"
          page={stockLogs.page}
          totalPages={stockLogs.totalPages}
          hrefFor={(p) => `/products/${product.id}?stockPage=${p}&editPage=${editLogs.page}`}
        />
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold">この商品の編集履歴</h2>
        <EditLogTable logs={editLogs.rows} />
        <Pager
          label="編集履歴"
          page={editLogs.page}
          totalPages={editLogs.totalPages}
          hrefFor={(p) => `/products/${product.id}?stockPage=${stockLogs.page}&editPage=${p}`}
        />
      </div>

      {/* 削除ボタンは owner にだけ表示する */}
      {!deleted && current.role === "owner" && (
        <div className="border-t border-gray-200 pt-4">
          <DeleteProductButton key={product.id} productId={product.id} name={product.name} />
        </div>
      )}
    </section>
  );
}
