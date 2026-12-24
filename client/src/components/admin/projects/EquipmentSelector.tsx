import { useState, useEffect, useMemo } from 'react';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { QrCode, Search, ShoppingCart, X, Plus } from 'lucide-react';
import { useScanQRCode } from '@/services/qrCodeService';
import { parseQRContent } from '@/utils/qrContent';
import QRScanner from '../QRScanner';
import inventoryService, { type InventoryItem } from '@/services/inventoryService';

interface EquipmentSelectorProps {
    selectedEquipment: string[];
    quantities?: Record<string, number | ''>;
    onQuantityChange?: (id: string, quantity: number | '') => void;
    onItemsChange?: (items: Record<string, InventoryItem>) => void;
    onSelectionChange: (ids: string[]) => void;
}

export default function EquipmentSelector({ selectedEquipment, onSelectionChange, onItemsChange, quantities, onQuantityChange }: EquipmentSelectorProps) {
    const scan = useScanQRCode();
    const [searchTerm, setSearchTerm] = useState('');
    const [activeCategory, setActiveCategory] = useState<string>('all');
    const [isQRScannerOpen, setIsQRScannerOpen] = useState(false);

    // Fetch Categories
    const { data: categoriesData } = useQuery({
        queryKey: ['categories'],
        queryFn: () => inventoryService.getCategories()
    });
    const categories = categoriesData?.data || [];

    // Fetch Inventory
    const { data: inventoryData, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
        queryKey: ['inventory', 'selector', activeCategory, searchTerm],
        initialPageParam: 1,
        queryFn: ({ pageParam }) => inventoryService.getItems({
            page: pageParam,
            category: activeCategory === 'all' ? undefined : activeCategory,
            search: searchTerm,
            status: 'AVAILABLE', // Only show available items
            limit: 50
        }),
        getNextPageParam: ({ pagination }) => pagination && pagination.page < pagination.pages ? pagination.page + 1 : undefined,
        staleTime: 0
    });
    const items = useMemo(() => inventoryData?.pages.flatMap(page => page.data as InventoryItem[]).filter(item => item.quantity > 0) ?? [], [inventoryData]);

    // Handle QR Scan
    const handleScanSuccess = (result: any) => {
        if (result.equipment) {
            const eqId = result.equipment._id;
            // Check if already selected
            if (selectedEquipment.includes(eqId)) {
                toast.warning('Bu ekipman zaten listede.');
                // Play error sound?
            } else if (result.equipment.status !== 'AVAILABLE' || result.equipment.quantity < 1) {
                toast.error(`Ekipman müsait değil: ${result.equipment.status}`);
            } else {
                onSelectionChange([...selectedEquipment, eqId]);
                toast.success(`${result.equipment.name} eklendi.`);
            }
        }
    };

    const toggleSelection = (id: string) => {
        if (selectedEquipment.includes(id)) {
            onSelectionChange(selectedEquipment.filter(eqId => eqId !== id));
        } else {
            onSelectionChange([...selectedEquipment, id]);
        }
    };

    const [itemMap, setItemMap] = useState<Record<string, InventoryItem>>({});
    useEffect(() => { onItemsChange?.(itemMap); }, [itemMap, onItemsChange]);

    useEffect(() => {
        if (items.length > 0) {
            setItemMap(prev => {
                const newMap = { ...prev };
                let hasChanges = false;
                items.forEach((item) => {
                    // Primitive id check / shallow diff
                    if (!newMap[item._id] || newMap[item._id].updatedAt !== item.updatedAt) {
                        newMap[item._id] = item;
                        hasChanges = true;
                    }
                });
                return hasChanges ? newMap : prev;
            });
        }
    }, [items]);

    // Previously assigned items are absent from the available-stock query.
    useEffect(() => {
        let cancelled = false;
        const missing = selectedEquipment.filter(id => !itemMap[id]);
        if (missing.length) {
            Promise.all(missing.map(async id => {
                try { return [id, (await inventoryService.getItem(id)).data]; }
                catch { return [id, { name: 'Kayıt alınamadı' }]; }
            })).then(entries => {
                if (!cancelled) setItemMap(prev => ({ ...prev, ...Object.fromEntries(entries) }));
            });
        }
        return () => { cancelled = true; };
    }, [selectedEquipment, itemMap]);

    // Update map manually on scan success if item not in list
    const handleScanSuccessWithMapUpdate = (result: any) => {
        if (result.equipment) {
            setItemMap(prev => ({ ...prev, [result.equipment._id]: result.equipment }));
            handleScanSuccess(result);
        }
    }

    return (
        <div className="flex flex-col h-[600px] border rounded-lg overflow-hidden bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-700">
            {/* Header / Tools */}
            <div className="p-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex flex-wrap gap-4 items-center justify-between">
                <div className="relative flex-1 min-w-[min(200px,100%)]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                    <input
                        type="text"
                        placeholder="Ekipman ara..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                        className="w-full pl-9 pr-4 py-2 bg-gray-100 dark:bg-gray-700 border-none rounded-lg focus:ring-2 focus:ring-blue-500"
                    />
                </div>


                {/* Inline QR Input */}
                <div className="relative flex-1 min-w-[min(200px,100%)]">
                    <QrCode className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                    <input
                        type="text"
                        placeholder="QR kod okutun..."
                        className="w-full pl-9 pr-4 py-2 bg-white border-2 border-blue-500 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm"
                        readOnly={scan.isPending}
                        onKeyDown={async (event) => {
                            if (event.key !== 'Enter') return;
                            event.preventDefault();
                            const input = event.currentTarget;
                            const raw = input.value.trim();
                            if (!raw || scan.isPending) return;
                            const code = parseQRContent(raw);
                            if (!code) return toast.error('Geçerli bir ekipman kodu girin.');
                            if (/^CASE-[A-Z0-9]{8}$/i.test(code)) return toast.error('Kasa çıkışı için Kasa Yönetimi sayfasını kullanın.');
                            try {
                                const result = await scan.mutateAsync({ qrContent: code });
                                if (!result.equipment) return toast.error('Bu kod ekipmana ait değil');
                                handleScanSuccessWithMapUpdate(result);
                                input.value = '';
                            } catch {
                                toast.error('Ekipman bulunamadı veya etiket pasif');
                            }
                        }}
                    />
                </div>

                <button
                    type="button"
                    onClick={() => setIsQRScannerOpen(true)}
                    className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition"
                >
                    <QrCode className="w-5 h-5" />
                    <span>Kamera</span>
                </button>
            </div>

            <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
                {/* Left Panel: Categories */}
                <div className="w-48 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 overflow-y-auto hidden md:block">
                    <div className="p-2">
                        <button
                            type="button"
                            onClick={() => setActiveCategory('all')}
                            className={`w-full text-left px-3 py-2 rounded-md mb-1 text-sm font-medium ${activeCategory === 'all' ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                        >
                            Tümü
                        </button>
                        {categories.map((cat: any) => (
                            <button
                                type="button"
                                key={cat._id}
                                onClick={() => setActiveCategory(cat._id)}
                                className={`w-full text-left px-3 py-2 rounded-md mb-1 text-sm font-medium truncate ${activeCategory === cat._id ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Center Panel: Equipment Grid */}
                <div className="flex-1 overflow-y-auto p-4 content-start">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {items.map((item) => (
                            <div
                                key={item._id}
                                onClick={() => toggleSelection(item._id)}
                                className={`
                                    cursor-pointer p-3 rounded-lg border transition-all relative
                                    ${selectedEquipment.includes(item._id)
                                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 ring-1 ring-blue-500'
                                        : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-blue-300 dark:hover:border-blue-600'
                                    }
                                `}
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <h3 className="font-medium text-gray-900 dark:text-gray-100 truncate pr-2">{item.name}</h3>
                                    {selectedEquipment.includes(item._id) && (
                                        <span className="bg-blue-500 text-white p-0.5 rounded-full">
                                            <Plus className="w-3 h-3 rotate-45" /> {/* Checkmark logic if needed */}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{item.model || '-'}</p>
                                <div className="flex items-center gap-2 mt-2">
                                    <span className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                                        Adet: {item.quantity}
                                    </span>
                                </div>
                            </div>
                        ))}
                        {hasNextPage && (
                            <button type="button" className="col-span-full p-2 text-blue-600"
                                disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
                                {isFetchingNextPage ? 'Yükleniyor…' : 'Daha fazla göster'}
                            </button>
                        )}
                        {items.length === 0 && !hasNextPage && (
                            <div className="col-span-full py-12 text-center text-gray-500">
                                Ekipman bulunamadı.
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Panel: Basket */}
                <div className="max-h-40 lg:max-h-none w-full lg:w-64 bg-white dark:bg-gray-800 border-l border-gray-200 dark:border-gray-700 overflow-y-auto flex flex-col">
                    <div className="p-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                            <ShoppingCart className="w-4 h-4" />
                            <span>Seçilenler ({selectedEquipment.length})</span>
                        </div>
                        {selectedEquipment.length > 0 && (
                            <button
                                type="button"
                                onClick={() => onSelectionChange([])}
                                className="text-xs text-red-500 hover:text-red-600"
                            >
                                Temizle
                            </button>
                        )}
                    </div>
                    <div className="p-2 space-y-2 flex-1">
                        {selectedEquipment.map(id => {
                            const item = itemMap[id];
                            return (
                                <div key={id} className="group flex items-center justify-between p-2 bg-gray-50 dark:bg-gray-700/50 rounded-md text-sm">
                                    <div className="truncate flex-1">
                                        <div className="font-medium text-gray-900 dark:text-gray-100 truncate">
                                            {item?.name || 'Yükleniyor...'}
                                        </div>
                                        <div className="text-xs text-gray-500">{item?.serialNumber || id.slice(-6)}</div>
                                        {quantities && onQuantityChange && (quantities[id] === undefined ? (
                                            <div className="text-xs text-gray-600 dark:text-gray-300">{item?.status === 'RETURN_PENDING' ? 'İade bekliyor' : 'Projede'} · {item?.quantity ?? '…'} adet</div>
                                        ) : item?.trackingType !== 'SERIALIZED' && (
                                            <label className="mt-1 flex items-center gap-1 text-xs text-gray-700 dark:text-gray-200">
                                                Adet
                                                <input type="number" min={1} max={item?.quantity} step={1} required
                                                    aria-label={`${item?.name || 'Ekipman'} çıkış adedi`}
                                                    value={quantities[id]}
                                                    onChange={event => onQuantityChange(id, event.target.value === '' ? '' : event.target.valueAsNumber)}
                                                    onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                                                    className="w-16 rounded border px-1 py-1 text-sm dark:bg-gray-800" />
                                                / {item?.quantity ?? '…'}
                                            </label>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        disabled={item?.status === 'RETURN_PENDING'}
                                        title={item?.status === 'RETURN_PENDING' ? 'Bekleyen satırı envanterden teslim alın' : 'Ekipmanı çıkar'}
                                        aria-label="Ekipmanı çıkar"
                                        onClick={() => toggleSelection(id)}
                                        className="text-gray-400 hover:text-red-500 lg:opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            );
                        })}
                        {selectedEquipment.length === 0 && (
                            <div className="text-center py-8 text-sm text-gray-400 px-4">
                                QR okutarak veya listeden seçerek ekleyin.
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* QR Scanner Modal */}
            {
                isQRScannerOpen && (
                    <QRScanner
                        onClose={() => setIsQRScannerOpen(false)}
                        onScanSuccess={(result) => handleScanSuccessWithMapUpdate(result)}
                    />
                )
            }
        </div >
    );
}
