import Link from 'next/link';

export default function ForbiddenPage() {
  return (
    <section className="p-6 space-y-4 text-gray-900 dark:text-gray-100">
      <h1 className="text-2xl font-bold">Erişim izniniz yok</h1>
      <p>Bu bölümü görüntülemek için yöneticinizden yetki isteyebilirsiniz.</p>
      <Link className="inline-block text-blue-600 dark:text-blue-300 underline" href="/admin/dashboard/">Panele dön</Link>
    </section>
  );
}
