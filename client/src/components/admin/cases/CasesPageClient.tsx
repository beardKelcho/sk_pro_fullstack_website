'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useQueryClient } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import { Permission } from '@/config/permissionCore';
import Link from 'next/link';
import { getStoredUserRole } from '@/utils/authStorage';
import CaseReceiptDialog from './CaseReceiptDialog';
import { outstanding, getCases, getCaseById, deleteCase, processCaseQR, Case } from '@/services/caseService';
import { toast } from 'react-toastify';
import QRCodePrintModal from '@/components/admin/QRCodePrintModal';

const QRScanner = dynamic(() => import('../QRScanner'), { ssr: false });

const isClosed = (box: Case) => ['COMPLETED', 'CANCELLED'].includes(box.project?.status);
const canReceive = (box: Case) => ['PROCESSED', 'RETURN_PENDING'].includes(box.status)
    && box.items.some(item => item.assignment && outstanding(item) > 0);
const caseStatus = (box: Case) => {
    if (box.status === 'RETURNED') return 'Teslim alındı';
    if (box.status === 'EXCEPTION') return 'Sayım tamamlandı · Hasar veya kayıp';
    if (!box.project) return 'Proje silindi';
    if (!canReceive(box)) return 'Eski kayıt · Envanterden kontrol edin';
    const left = box.items.reduce((sum, row) => sum + outstanding(row), 0);
    const partial = box.items.some(row => row.quantity !== outstanding(row));
    if (box.status === 'RETURN_PENDING' || isClosed(box)) {
        const pending = box.items.reduce((sum, row) => sum + (row.awaitingReturn ? outstanding(row) : 0), 0);
        return (isClosed(box) ? 'Proje kapandı · ' : '') + 'İade bekliyor · ' + pending + ' adet' +
            (left > pending ? ' · Projede ' + (left - pending) : '');
    }
    return partial ? 'Kısmi teslim · ' + left + ' adet kaldı' : 'İşlendi / Çıkış Yapıldı';
};
const contentLine = ({ equipment, quantity }: Case['items'][number]) =>
    `${quantity} × ${equipment?.name || 'Silinmiş ekipman'}${equipment?.serialNumber ? ' · ' + equipment.serialNumber : ''}`;

export default function CasesPage() {
    const canUpdate = usePermission(Permission.EQUIPMENT_UPDATE);
    const canScan = usePermission(Permission.QR_SCAN);
    const canDispatch = canUpdate && canScan;
    const [receiving, setReceiving] = useState<Case | null>(null);
    const queryClient = useQueryClient();
    const [scanning, setScanning] = useState(false);
    const canManage = ['ADMIN', 'FIRMA_SAHIBI', 'PROJE_YONETICISI'].includes(getStoredUserRole());
    const removeCase = async (box: Case) => {
        if (!window.confirm(box.name + ' adlı bekleyen kasa silinsin mi?')) return;
        try {
            await deleteCase(box._id);
            setCases(prev => prev.filter(item => item._id !== box._id));
            toast.success('Kasa silindi');
        } catch {
            toast.error('Kasa silinemedi. Kasa durumunu kontrol edin.');
            await fetchCases();
        }
    };
    const [scannedCode, setScannedCode] = useState('');
    const [cases, setCases] = useState<Case[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedCase, setSelectedCase] = useState<Case | null>(null);
    const [showQRModal, setShowQRModal] = useState(false);

    useEffect(() => {
        const code = new URLSearchParams(window.location.search).get('qr');
        if (code && /^CASE-[A-Z0-9]{8}$/i.test(code)) setScannedCode(code.toUpperCase());
        fetchCases();
    }, []);

    const fetchCases = async () => {
        try {
            setLoading(true);
            const data = await getCases();
            setCases(data);
        } catch (error) {
            toast.error('Kasalar yüklenirken bir hata oluştu.');
        } finally {
            setLoading(false);
        }
    };

    const dispatchCase = async (code: string) => {
        const match = cases.find(box => box.qrCode === code);
        if (!match) {
            await fetchCases();
            throw new Error('Kasa bulunamadı. Liste yenilendi, kodu kontrol edin.');
        }
        const box = await getCaseById(match._id);
        if (canReceive(box)) {
            setReceiving(box);
            return true;
        }
        if (box.status !== 'PENDING') throw new Error(caseStatus(box));
        if (!box.project || isClosed(box)) throw new Error('Önce kasaya açık bir proje atayın.');
        if (box.items.some(item => !item.equipment)) throw new Error('Kasada silinmiş ekipman var. İçeriği düzenleyin.');
        const prompt = [box.name, `Proje: ${box.project.name}`, ...box.items.map(contentLine),
            '', 'Bu ekipmanlar depodan çıkarılsın mı?'].join('\n');
        if (!window.confirm(prompt)) return false;
        try {
            await processCaseQR(code, box.updatedAt);
            void queryClient.invalidateQueries({ queryKey: ['inventory'] });
            void queryClient.invalidateQueries({ queryKey: ['projects'] });
            toast.success('Kasa projeye atandı.');
            return true;
        } finally {
            await fetchCases();
        }
    };

    const visibleCases = scannedCode ? cases.filter(box => box.qrCode === scannedCode) : cases;
    const handlePrintQR = (c: Case) => {
        setSelectedCase(c);
        setShowQRModal(true);
    };

    return (
        <div className="space-y-6">
            {scannedCode && <div className="flex flex-wrap gap-3 rounded-lg bg-blue-50 p-3 text-sm dark:bg-blue-950 dark:text-white">
                <span>Okutulan kasa · {scannedCode}</span>
                <Link href="/admin/cases/" onClick={() => setScannedCode('')} className="ml-auto underline">Tüm kasaları göster</Link>
            </div>}
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Kasa Yönetimi</h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                        Projeler için hazırlanan hazır ekipman kasalarını yönetin.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {canDispatch && <button type="button" disabled={loading} onClick={() => setScanning(true)}
                        className="border rounded-lg px-4 py-2 text-sm dark:text-white">Kasa QR Tara</button>}
                    {scanning && <QRScanner onCaseScan={dispatchCase} onClose={() => setScanning(false)} />}
                    {canManage && <Link href="/admin/cases/add">
                        <button className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm flex items-center">
                            <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4"></path>
                            </svg>
                            Yeni Kasa Ekle
                        </button>
                    </Link>}
                </div>
            </div>

            {/* Case List */}
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-gray-50 dark:bg-gray-700/50 border-b border-gray-200 dark:border-gray-700">
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Kasa Adı</th>
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Proje</th>
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">İçerik</th>
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Durum</th>
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">QR Kod</th>
                                <th className="py-3 px-4 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider text-right">İşlemler</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                            {loading ? (
                                <tr>
                                    <td colSpan={6} className="py-8 text-center text-gray-500 dark:text-gray-400">Yükleniyor...</td>
                                </tr>
                            ) : visibleCases.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="py-8 text-center text-gray-500 dark:text-gray-400">{scannedCode ? 'Bu kodla eşleşen kasa bulunamadı.' : 'Henüz hiç kasa oluşturulmamış.'}</td>
                                </tr>
                            ) : (
                                visibleCases.map((c) => (
                                    <tr key={c._id} className="hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                        <td className="py-3 px-4">
                                            <div className="font-medium text-gray-900 dark:text-white">{c.name}</div>
                                            {c.description && <div className="text-xs text-gray-500 dark:text-gray-400">{c.description}</div>}
                                        </td>
                                        <td className="py-3 px-4">
                                            {c.project ? (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300">
                                                    {c.project.name}
                                                </span>
                                            ) : (
                                                <span className="text-gray-400 text-sm">Atanmadı</span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4">
                                            <div className="text-sm text-gray-600 dark:text-gray-300">
                                                <details>
                                                    <summary className="cursor-pointer">{c.items.length} çeşit · {c.items.reduce((sum, item) => sum + item.quantity, 0)} adet</summary>
                                                    <ul className="mt-2">
                                                        {c.items.map((item, index) => <li key={index}>{contentLine(item)}
                                                            {item.assignment && <div className="text-xs mt-1 mb-2">
                                                                {item.awaitingReturn && <span>İade bekliyor · </span>}
                                                                Sağlam {item.returned || 0} · Hasarlı {item.damaged || 0} · Kayıp {item.missing || 0} · Bekleyen {outstanding(item)}
                                                            </div>}
                                                        </li>)}
                                                    </ul>
                                                </details>
                                            </div>
                                        </td>
                                        <td className="py-3 px-4">
                                            {c.status !== 'PENDING' ? (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300">
                                                    <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
                                                    {caseStatus(c)}
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300">
                                                    <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                                                    {isClosed(c) ? 'Yeni proje seçin' : 'Bekliyor'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4">
                                            <span className="font-mono text-xs bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded text-gray-600 dark:text-gray-300">
                                                {c.qrCode}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            {canDispatch && scannedCode && c.status === 'PENDING' && c.project && !isClosed(c) && (
                                                <button type="button" className="mr-3 text-sm text-blue-600"
                                                    onClick={() => dispatchCase(c.qrCode).catch(err => toast.error(err.message))}>Çıkışı onayla</button>
                                            )}
                                            {canDispatch && canReceive(c) && (
                                                <button type="button" className="mr-3 text-sm font-semibold text-blue-600 dark:text-blue-300"
                                                    onClick={() => dispatchCase(c.qrCode).catch(err => toast.error(err.message))}>Teslim al</button>
                                            )}
                                            {canManage && c.status === 'PENDING' && (
                                                <>
                                                    <Link className="mr-3 text-sm text-blue-600" href={'/admin/cases/add/?id=' + c._id}>Düzenle</Link>
                                                    <button type="button" className="mr-3 text-sm text-red-600" onClick={() => removeCase(c)}>Sil</button>
                                                </>
                                            )}
                                            <button
                                                aria-label="QR Kod Yazdır"
                                                onClick={() => handlePrintQR(c)}
                                                className="p-1.5 text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-900/20 rounded hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors tooltip tooltip-left"
                                                data-tip="QR Kod Yazdır"
                                            >
                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"></path>
                                                </svg>
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {receiving && <CaseReceiptDialog box={receiving} close={() => setReceiving(null)} refresh={async () => {
                void queryClient.invalidateQueries({ queryKey: ['inventory'] });
                void queryClient.invalidateQueries({ queryKey: ['projects'] });
                await fetchCases();
            }} />}
            {/* QR Modal */}
            <QRCodePrintModal
                isOpen={showQRModal}
                onClose={() => setShowQRModal(false)}
                code={selectedCase?.qrCode || ''}
                entityName={selectedCase?.name}
                entityType="Kasa"
            />
        </div>
    );
}
