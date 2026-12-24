'use client';
import { Suspense } from 'react';

import logger from '@/utils/logger';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePermission } from '@/hooks/usePermission';
import { Permission } from '@/config/permissionCore';
import type { InventoryItem, Category, Location } from '@/services/inventoryService';
import { toast } from 'react-toastify';
import { ArrowLeft, Edit, QrCode } from 'lucide-react';

const ReturnModal = dynamic(() => import('./ReturnModal'), { ssr: false });
const EditItemModal = dynamic(() => import('@/components/admin/inventory/EditItemModal'), {
    ssr: false,
    loading: () => null,
});

const QRCodeModal = dynamic(() => import('@/components/admin/inventory/QRCodeModal'), {
    ssr: false,
    loading: () => null,
});

const getInventoryService = async () => (await import('@/services/inventoryService')).default;

function InventoryItemViewContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const id = searchParams.get('id') as string;
    const canEdit = usePermission(Permission.EQUIPMENT_UPDATE);
    const [item, setItem] = useState<InventoryItem | null>(null);
    const [loading, setLoading] = useState(true);

    // Modals
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [receipt, setReceipt] = useState<InventoryItem | null>(null);
    const [qrItem, setQrItem] = useState<InventoryItem | null>(null);
    const [categories, setCategories] = useState<Category[]>([]);
    const [locations, setLocations] = useState<Location[]>([]);
    const [categoriesLoading, setCategoriesLoading] = useState(false);

    const fetchData = React.useCallback(async () => {
        setLoading(true);
        try {
            const inventoryService = await getInventoryService();
            const itemRes = await inventoryService.getItem(id);

            // Backend "getItem" returns { success: true, data: ... } or just data depending on controller
            // Controller returns { success: true, data: item } wrapper usually
            const itemData = itemRes.data || itemRes;
            setItem(itemData);
        } catch (error) {
            logger.error(error instanceof Error ? error.message : String(error), { error });
            toast.error('Ekipman detayları alınamadı');
            router.push('/admin/inventory');
        } finally {
            setLoading(false);
        }
    }, [id, router]);

    useEffect(() => {
        if (id) {
            fetchData();
        }
    }, [id, fetchData]);

    const ensureCategoriesLoaded = React.useCallback(async () => {
        if (categories.length > 0 || categoriesLoading) {
            return;
        }

        setCategoriesLoading(true);
        try {
            const inventoryService = await getInventoryService();
            const [categoriesResponse, locationResponse] = await Promise.all([
                inventoryService.getCategories(), inventoryService.getLocations(),
            ]);
            setLocations(locationResponse.data || []);
            setCategories(categoriesResponse.data || categoriesResponse);
        } catch (error) {
            logger.error(error instanceof Error ? error.message : String(error), { error });
            toast.error('Kategoriler alınamadı');
        } finally {
            setCategoriesLoading(false);
        }
    }, [categories.length, categoriesLoading]);

    if (loading) {
        return (
            <div className="flex justify-center items-center min-h-screen">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
            </div>
        );
    }

    if (!item) return null;

    const getStatusBadge = (status: string) => {
        const colors: Record<string, string> = {
            'AVAILABLE': 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
            'RETURN_PENDING': 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
            'IN_USE': 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
            'MAINTENANCE': 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
            'RETIRED': 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
            'MISSING': 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300'
        };
        const labels: Record<string, string> = {
            'AVAILABLE': 'Müsait',
            'IN_USE': 'Kullanımda',
            'RETURN_PENDING': 'İade bekliyor',
            'MAINTENANCE': 'Bakımda',
            'RETIRED': 'Emekli',
            'MISSING': 'Kayıp'
        };
        return (
            <span className={`px-3 py-1 rounded-full text-sm font-semibold ${colors[status] || 'bg-gray-100'}`}>
                {labels[status] || status}
            </span>
        );
    };

    const getCategoryName = (cat: unknown) => {
        if (!cat) return '-';
        if (typeof cat === 'object') return (cat as { name?: string }).name || '-';
        // Find in categories if we have ID
        const found = categories.find(c => c._id === cat);
        return found ? String(found.name) : String(cat);
    };

    return (
        <div className="p-6 max-w-5xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <Link
                        href="/admin/inventory"
                        className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors"
                    >
                        <ArrowLeft className="w-6 h-6" />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{item.name}</h1>
                        <p className="text-gray-500 dark:text-gray-400">{item.brand} {item.model}</p>
                    </div>
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={() => setQrItem(item)}
                        className="p-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 rounded-lg tooltip"
                        title="QR Kod"
                    >
                        <QrCode className="w-5 h-5" />
                    </button>
                    {canEdit && <button
                        onClick={() => {
                            ensureCategoriesLoaded().catch(() => undefined);
                            setIsEditModalOpen(true);
                        }}
                        disabled={categoriesLoading}
                        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                    >
                        <Edit className="w-4 h-4" />
                        {categoriesLoading ? 'Hazırlanıyor...' : 'Düzenle'}
                    </button>}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Main Info */}
                <div className="lg:col-span-2 space-y-6">
                    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                        <h2 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Genel Bilgiler</h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">Durum</label>
                                <div className="mt-1">{getStatusBadge(item.status === 'AVAILABLE' && item.quantity === 0 ? 'Stokta yok' : item.status)}</div>
                            </div>
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">Kategori</label>
                                <p className="font-medium text-gray-900 dark:text-white mt-1">{getCategoryName(item.category)}</p>
                            </div>
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">Seri Numarası</label>
                                <p className="font-mono text-gray-900 dark:text-white mt-1">{item.serialNumber || '-'}</p>
                            </div>
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">{item.status === 'MISSING' ? 'Son kayıtlı depo' : 'Konum'}</label>
                                <p className="font-medium text-gray-900 dark:text-white mt-1">
                                    {item.location && typeof item.location === 'object' ? item.location.name : (item.location || '-')}
                                </p>
                            </div>
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">Miktar</label>
                                <p className="font-medium text-gray-900 dark:text-white mt-1">{item.quantity} Adet</p>
                            </div>
                            <div>
                                <label className="text-sm text-gray-500 dark:text-gray-400">Kritik Stok Seviyesi</label>
                                <p className="font-medium text-gray-900 dark:text-white mt-1">{item.criticalStockLevel}</p>
                            </div>
                        </div>
                    </div>

                    {['IN_USE', 'RETURN_PENDING'].includes(item.status) && (
                        <section className="mb-5 rounded-lg bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-950 dark:text-amber-100">
                            <p className="font-semibold">{item.currentProject?.name} · {item.quantity} adet</p>
                            {item.currentCase && <p>{item.currentCase.name} · {item.currentCase.qrCode}</p>}
                            <p className="mt-1">Teslimi onaylanana kadar bu ekipman depoda müsait sayılmaz.</p>
                            {canEdit && <button type="button" onClick={() => setReceipt(item)}
                                className="mt-3 rounded-lg bg-blue-600 px-3 py-2 text-white">İade al veya kayıp bildir</button>}
                        </section>
                    )}
                    {/* Sub Components */}
                    {!!item.allocations?.length && (
                        <section className="mb-6 text-sm text-gray-800 dark:text-gray-100">
                            <h3 className="font-semibold mb-2">Projelerdeki adetler</h3>
                            <ul className="divide-y dark:divide-gray-700">
                                {item.allocations.map(allocation => (
                                    <li key={allocation._id} className="flex flex-wrap items-center gap-3 py-3">
                                        <div className="flex-1 min-w-36">
                                            <p>{allocation.currentProject?.name || 'Proje kaydı bulunamadı'} {allocation.currentProject?.location}</p>
                                            {allocation.currentCase && <p>{allocation.currentCase.name} · {allocation.currentCase.qrCode}</p>}
                                            {getStatusBadge(allocation.status)}
                                        </div>
                                        <strong>{allocation.quantity} Adet</strong>
                                        {canEdit && <button type="button" data-testid={`allocation-return-${allocation._id}`}
                                            className="rounded-lg border border-blue-500 text-blue-600 dark:text-blue-300 px-3 py-2"
                                            onClick={() => setReceipt({ ...item, ...allocation, sourceEquipment: item._id })}>İade al</button>}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {item.subComponents && item.subComponents.length > 0 && (
                        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                            <h2 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Alt Bileşenler (System Builder)</h2>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-gray-50 dark:bg-gray-900/50">
                                        <tr>
                                            <th className="px-4 py-2 font-medium text-gray-500">Parça</th>
                                            <th className="px-4 py-2 font-medium text-gray-500">Tip</th>
                                            <th className="px-4 py-2 font-medium text-gray-500">Seri No</th>
                                            <th className="px-4 py-2 font-medium text-gray-500">Özellikler</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                                        {item.subComponents.map((sub, idx) => (
                                            <tr key={idx}>
                                                <td className="px-4 py-2 text-gray-900 dark:text-white">{sub.name}</td>
                                                <td className="px-4 py-2 text-gray-500">{sub.type}</td>
                                                <td className="px-4 py-2 font-mono text-gray-500">{sub.serialNumber || '-'}</td>
                                                <td className="px-4 py-2 text-gray-500">{sub.specs || '-'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>

                {/* Sidebar Info */}
                <div className="space-y-6">
                    {/* QR Code */}
                    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                        <h2 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Hızlı İşlemler</h2>
                        <div className="space-y-4">
                            <button
                                onClick={() => setQrItem(item)}
                                className="w-full flex items-center justify-center gap-2 p-3 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                            >
                                <QrCode className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                                <span className="text-gray-700 dark:text-gray-300 font-medium">QR Kod Görüntüle</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {receipt && <ReturnModal isOpen item={receipt} onClose={() => setReceipt(null)}
                onSuccess={() => {
                    if (item.sourceEquipment) router.replace('/admin/inventory/view/?id=' + item.sourceEquipment);
                    else void fetchData();
                }} />}
            {/* Modals */}
            {isEditModalOpen && (
                <EditItemModal
                    isOpen={isEditModalOpen}
                    onClose={() => setIsEditModalOpen(false)}
                    onSuccess={fetchData}
                    item={item}
                    categories={categories}
                    onCategoriesChange={setCategories}
                    locations={locations}
                />
            )}

            {qrItem && (
                <QRCodeModal
                    isOpen={!!qrItem}
                    onClose={() => setQrItem(null)}
                    item={qrItem}
                />
            )}
        </div>
    );
}

export default function InventoryItemView() {
    return (
        <Suspense fallback={
            <div className="flex justify-center items-center min-h-screen">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
            </div>
        }>
            <InventoryItemViewContent />
        </Suspense>
    );
}
