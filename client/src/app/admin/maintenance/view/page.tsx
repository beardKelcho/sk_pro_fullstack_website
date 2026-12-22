'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import { Permission } from '@/config/permissionCore';
import { getMaintenanceById, getPriorityLabel, getStatusLabel, getTypeLabel } from '@/services/maintenanceService';

const date = (value?: string | null) => value ? value.slice(0, 10).split('-').reverse().join('.') : '—';

function MaintenanceDetails() {
  const id = useSearchParams().get('id') || '';
  const canEdit = usePermission(Permission.MAINTENANCE_UPDATE);
  const valid = /^[a-f0-9]{24}$/i.test(id);
  const { data, isLoading, error } = useQuery({
    queryKey: ['maintenance', id],
    queryFn: () => getMaintenanceById(id),
    enabled: valid,
    staleTime: 0,
    retry: false,
  });
  if (isLoading) return <p>Bakım kaydı yükleniyor…</p>;
  if (!valid || error || !data) return <p role="alert">Bakım kaydı açılamadı. Kayıt numarasını ve erişim izninizi kontrol edin.</p>;

  const item = typeof data.equipment === 'string' ? null : data.equipment;
  const itemId = item?._id || item?.id;
  const fields = [
    ['Durum', getStatusLabel(data.status)],
    ['Bakım tipi', getTypeLabel(data.type)],
    ['Öncelik', getPriorityLabel(data.priority || 'MEDIUM')],
    ['Teknisyen', typeof data.assignedTo === 'string' ? data.assignedTo : data.assignedTo?.name],
    ['Başlangıç', date(data.scheduledDate)],
    ['Planlanan bitiş', date(data.plannedEndDate)],
    ['Tamamlanma', date(data.completedDate)],
    ['Sonraki bakım', date(data.nextMaintenanceDate)],
    ['Maliyet', data.cost == null ? '—' : data.cost.toLocaleString('tr-TR') + ' TL'],
    ['Parçalar', data.parts?.join(', ')],
    ['Açıklama', data.description],
    ['Notlar', data.notes],
  ];
  return (
    <>
      <div className="flex flex-wrap gap-4 justify-between items-center">
        <h1 className="text-2xl font-bold">Bakım detayı</h1>
        {canEdit && <Link className="rounded-lg bg-blue-600 text-white px-4 py-2" href={`/admin/maintenance/edit/?id=${id}`}>Düzenle</Link>}
      </div>
      {itemId ? (
        <Link href={`/admin/inventory/view/?id=${itemId}`} className="inline-block text-blue-600 dark:text-blue-300 underline">
          {[item?.name, item?.model, item?.serialNumber].filter(Boolean).join(' · ')}
        </Link>
      ) : <p>Ekipman kaydı bulunamadı.</p>}
      <dl className="grid gap-x-8 sm:grid-cols-2">
        {fields.map(([name, value]) => (
          <div key={name} className="py-4 border-t dark:border-gray-700">
            <dt className="text-sm text-gray-600 dark:text-gray-400">{name}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export default function MaintenanceViewPage() {
  return (
    <section className="max-w-4xl mx-auto space-y-5 text-gray-900 dark:text-gray-100">
      <Link href="/admin/maintenance/" className="text-sm underline">Bakım listesine dön</Link>
      <Suspense fallback={<p>Bakım kaydı yükleniyor…</p>}><MaintenanceDetails /></Suspense>
    </section>
  );
}
