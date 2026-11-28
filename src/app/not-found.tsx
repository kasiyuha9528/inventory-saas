import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-gray-50 p-4 text-gray-900">
      <div className="mx-auto my-6 max-w-md space-y-3 rounded-lg border border-gray-200 bg-white p-5">
        <h1 className="text-lg font-bold">ページが見つかりません</h1>
        <p className="text-sm">アドレスが間違っているか、ページがなくなった可能性があります。</p>
        <Link href="/products" className="text-sm text-blue-700 underline">
          商品一覧へ
        </Link>
      </div>
    </main>
  );
}
