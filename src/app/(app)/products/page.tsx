import { getAppContext } from "@/lib/auth";

// フェーズ3で商品一覧に置き換える仮ページ
export default async function ProductsPage() {
  const ctx = await getAppContext();

  return (
    <section>
      <h1 className="text-lg font-bold">商品一覧</h1>
      <p className="mt-2 text-sm text-gray-600">
        ようこそ、{ctx.displayName} さん。商品管理はフェーズ3で実装します。
      </p>
    </section>
  );
}
