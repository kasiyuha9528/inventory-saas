import Link from "next/link";
import { Suspense } from "react";
import ProductList from "@/components/ProductList";
import { getAppContext } from "@/lib/auth";
import { listProducts } from "@/lib/products";

export default function ProductsPage({ searchParams }: PageProps<"/products">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Products searchParams={searchParams} />
    </Suspense>
  );
}

async function Products({ searchParams }: Pick<PageProps<"/products">, "searchParams">) {
  const [{ current }, params] = await Promise.all([getAppContext(), searchParams]);
  // 所属がない場合は、レイアウトが店舗の作成・参加の画面を出す
  if (!current) return null;
  const products = await listProducts(current.storeId);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">商品一覧</h1>
        <Link
          href="/products/new"
          className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white"
        >
          商品を登録
        </Link>
      </div>

      {params.notice === "deleted" && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-900">
          商品を削除しました。履歴は残ります。
        </p>
      )}

      {/* 店舗が変わったら、検索の条件を引き継がない */}
      <ProductList key={current.storeId} products={products} />
    </section>
  );
}
