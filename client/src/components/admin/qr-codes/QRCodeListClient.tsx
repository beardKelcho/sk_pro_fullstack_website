'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';
import { hasPermission, Permission } from '@/config/permissionCore';
import { getStoredUserPermissions, getStoredUserRole } from '@/utils/authStorage';
import inventoryService, { InventoryItem } from '@/services/inventoryService';
import { getAllProjects } from '@/services/projectService';
import { useCreateQRCode, useQRCodes } from '@/services/qrCodeService';

const QRScanner = dynamic(() => import('../QRScanner'), { ssr: false });

type Target = 'Equipment' | 'Project';
const control = 'rounded-md border p-2 bg-white dark:bg-gray-800 dark:border-gray-600';
const primary = 'rounded-md bg-[#0066CC] text-white px-4 py-2 disabled:opacity-50';

function CreateLabel() {
  const [target, setTarget] = useState<Target>('Equipment');
  const [search, setSearch] = useState('');
  const [relatedId, setRelatedId] = useState('');
  const create = useCreateQRCode();
  const router = useRouter();
  const records = useQuery({
    queryKey: ['qrTargets', target, search],
    queryFn: async () => {
      const params = { page: 1, limit: 50, search: search.trim() };
      if (target === 'Equipment') {
        const items: InventoryItem[] = (await inventoryService.getItems(params)).data;
        return items.filter(item => !item.sourceEquipment).map(item => ({ id: item._id, name: item.name, detail: item.serialNumber || item._id }));
      }
      const { projects } = await getAllProjects({ ...params, dateScope: 'all' });
      return projects.map(project => ({ id: project._id || project.id, name: project.name, detail: project.startDate?.slice(0, 10) }));
    },
  });

  return (
    <form className="flex flex-wrap gap-3" onSubmit={async event => {
      event.preventDefault();
      const selected = records.data?.find(record => record.id === relatedId);
      if (!selected || create.isPending) return;
      try {
        const { qrCode } = await create.mutateAsync({
          relatedId, relatedType: target, type: target === 'Equipment' ? 'EQUIPMENT' : 'PROJECT', title: selected.name,
        });
        router.push(`/admin/qr-codes?id=${qrCode._id || qrCode.id}`);
      } catch {
        toast.error('QR kod oluşturulamadı. Seçtiğiniz kaydı kontrol edip tekrar deneyin.');
      }
    }}>
      <select className={control} aria-label="Kayıt türü" value={target} onChange={event => {
        setTarget(event.target.value as Target); setSearch(''); setRelatedId('');
      }}>
        <option value="Equipment">Ekipman</option>
        <option value="Project">Proje</option>
      </select>
      <input className={control} type="search" aria-label="Kayıt ara" placeholder="Kayıt ara" value={search}
        onChange={event => { setSearch(event.target.value); setRelatedId(''); }} />
      <select className={control + ' max-w-full flex-1'} aria-label="İlişkili kayıt" required value={relatedId} onChange={event => setRelatedId(event.target.value)}>
        <option value="">{records.isLoading ? 'Yükleniyor…' : records.data?.length ? 'Kayıt seçin' : 'Kayıt bulunamadı'}</option>
        {records.data?.map(item => <option key={item.id} value={item.id}>{item.name} · {item.detail}</option>)}
      </select>
      <button className={primary} type="submit" disabled={!relatedId || create.isPending}>QR Kod Oluştur</button>
      {records.isError && <p role="alert">Kayıtlar alınamadı. <button type="button" onClick={() => records.refetch()}>Tekrar dene</button></p>}
    </form>
  );
}

export default function QRCodeListClient() {
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const { data, isLoading, isError, refetch } = useQRCodes({ page, limit: 20 });
  const canCreate = hasPermission(getStoredUserRole(), Permission.QR_CREATE, getStoredUserPermissions());
  return (
    <div className="space-y-5 text-gray-900 dark:text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">QR Kodlar</h1>
        <button type="button" className={control + ' ml-auto'} onClick={() => setScanning(true)}>QR Tara</button>
        {scanning && <QRScanner onClose={() => setScanning(false)}
                        onCaseLookup={code => router.push('/admin/cases/?qr=' + encodeURIComponent(code))}
          onProjectScan={id => router.push(`/admin/projects/view/?id=${id}`)}
          onScanSuccess={({ equipment }) => router.push(`/admin/inventory/view/?id=${equipment._id}`)} />}
        {canCreate && <button type="button" className={primary} aria-expanded={showCreate}
          onClick={() => setShowCreate(!showCreate)}>{showCreate ? 'Vazgeç' : 'Yeni QR Kod'}</button>}
      </div>
      {showCreate && <CreateLabel />}
      {isLoading && <p>Yükleniyor…</p>}
      {isError && <p role="alert">QR kodlar alınamadı. <button className={control} onClick={() => refetch()}>Tekrar dene</button></p>}
      {data && data.qrCodes.length === 0 && <p>Henüz QR kod bulunmuyor.</p>}
      <ul className="divide-y dark:divide-gray-700">
        {data?.qrCodes.map(code => (
          <li key={code._id || code.id}>
            <Link className="flex flex-wrap items-center justify-between gap-2 py-4 hover:underline" href={`/admin/qr-codes?id=${code._id || code.id}`}>
              <span><strong>{code.title || code.code}</strong><span className="block text-sm">{code.code}</span></span>
              <span>{code.isActive ? 'Aktif' : 'Pasif'} · {code.scanCount} tarama</span>
            </Link>
          </li>
        ))}
      </ul>
      {data && data.totalPages > 1 && <div className="flex items-center gap-4">
        <button className={control} disabled={page === 1} onClick={() => setPage(page - 1)}>Önceki</button>
        {page} / {data.totalPages}
        <button className={control} disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Sonraki</button>
      </div>}
    </div>
  );
}
