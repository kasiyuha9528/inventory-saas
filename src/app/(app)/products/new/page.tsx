import Link from "next/link";
import { Suspense } from "react";
import { NewProductForm } from "@/components/ProductForm";
import { getAppContext } from "@/lib/auth";

export default function NewProductPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <NewProduct />
    </Suspense>
  );
}

async function NewProduct() {
  const { current } = await getAppContext();
  if (!current) return null;

  return (
    <section className="mx-auto max-w-lg space-y-4">
      <Link href="/products" className="text-sm text-blue-700 underline">
        ← 商品一覧に戻る
      </Link>
      <h1 className="text-lg font-bold">商品の新規登録</h1>
      <p className="text-sm text-gray-600">「{current.storeName}」に登録します。</p>
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        {/* 店舗が変わったら、入力中の内容を引き継がない */}
        <NewProductForm key={current.storeId} storeId={current.storeId} />
      </div>
    </section>
  );
}
