'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { type Case, type ReceiptCounts, outstanding, receiveCase } from '@/services/caseService';

const fields = [['returned', 'Sağlam'], ['damaged', 'Hasarlı'], ['missing', 'Kayıp']] as const;
const empty = { returned: 0, damaged: 0, missing: 0 };
const count = (row: ReceiptCounts) => row.returned + row.damaged + row.missing;

export default function CaseReceiptDialog({ box, close, refresh }: {
    box: Case; close: () => void; refresh: () => Promise<void>;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const { submitting, begin, finish } = useSubmitLock();
    const [counts, setCounts] = useState<Record<string, ReceiptCounts>>({});
    const [error, setError] = useState('');
    const lines = box.items.filter(item => outstanding(item) > 0 && item.assignment);
    const remaining = lines.reduce((sum, item) => sum + outstanding(item), 0);
    const total = Object.values(counts).reduce((sum, row) => sum + count(row), 0);
    const invalid = lines.some(item => count(counts[item.assignment!] || empty) > outstanding(item));

    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        return () => node?.close();
    }, []);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!total || invalid || !begin()) return;
        try {
            setError('');
            const rows = Object.entries(counts).filter(([, row]) => count(row) > 0)
                .map(([assignment, row]) => ({ assignment, ...row }));
            const result = await receiveCase(box, rows);
            toast.success(result.status === 'RETURNED' ? 'Kasa teslim alındı.' :
                result.status === 'EXCEPTION' ? 'Kasa sayımı tamamlandı. Hasar veya kayıp kaydedildi.' :
                    'Kısmi teslim kaydedildi.');
            close();
            await refresh();
        } catch (err) {
            const response = (err as { response?: { status?: number; data?: { message?: string } } }).response;
            const message = response?.data?.message || 'İşlem doğrulanamadı. Yeniden saymadan önce listeyi yenileyin.';
            if (response?.status === 409) { toast.error(message); close(); await refresh(); }
            else setError(message);
        } finally { finish(); }
    };

    return (
        <dialog ref={dialog} aria-labelledby="receipt-title" onCancel={e => { e.preventDefault(); if (!submitting) close(); }}
            className="fixed inset-0 m-auto max-h-[90dvh] w-[min(36rem,94vw)] overflow-y-auto rounded-2xl bg-white text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-900 dark:text-white">
            <form onSubmit={submit}>
                <div className="space-y-3 p-5">
                    <h2 id="receipt-title" className="text-xl font-semibold">Kasa teslimi</h2>
                    <p className="font-medium">{box.name} · {box.project?.name}</p>
                    <p className="text-sm">Sadece saydığınız adetleri girin. Sağlamlar depoya, hasarlılar bakıma alınır. Kayıplar stoktan ayrı izlenir. Boş bıraktığınız adetler bekler.</p>
                    {lines.map(item => {
                        const id = item.assignment!;
                        const row = counts[id] || empty;
                        const left = outstanding(item) - count(row);
                        return (
                            <fieldset key={id} disabled={submitting} className="rounded-xl border p-3 dark:border-gray-700">
                                <legend className="px-1 font-medium">{item.equipment?.name} {item.equipment?.serialNumber}</legend>
                                <div className="flex justify-between gap-2 text-sm">
                                    <span>Bekleyen {outstanding(item)} / {item.quantity}</span>
                                    <button type="button" className="text-blue-600 dark:text-blue-300"
                                        disabled={row.missing + row.damaged > outstanding(item)}
                                        onClick={() => setCounts({ ...counts, [id]: { ...row, returned: outstanding(item) - row.missing - row.damaged } })}>
                                        Kalanı sağlam işaretle
                                    </button>
                                </div>
                                <div className="mt-3 grid grid-cols-3 gap-2">
                                    {fields.map(([key, label]) => (
                                        <label key={key} className="text-sm">{label}
                                            <input type="number" min={0} max={outstanding(item)} step={1} placeholder="0"
                                                data-testid={`case-${key}-${id}`} value={row[key] || ''}
                                                onChange={event => setCounts({ ...counts, [id]: { ...row, [key]: Number(event.target.value) } })}
                                                className="mt-1 w-full rounded-lg border bg-transparent p-2" />
                                        </label>
                                    ))}
                                </div>
                                {left < 0 && <p role="alert" className="mt-2 text-sm text-red-600">Bekleyen adedi aştınız.</p>}
                            </fieldset>
                        );
                    })}
                    {error && <p role="alert" className="text-red-600">{error}</p>}
                </div>
                <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t bg-white p-4 dark:bg-gray-900">
                    <span className="mr-auto text-sm">{invalid ? 'Adetleri kontrol edin' : (remaining - total) + ' adet bekleyecek'}</span>
                    <button type="button" disabled={submitting} onClick={close}>Vazgeç</button>
                    <button type="submit" disabled={submitting || invalid || total <= 0}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">Teslimi kaydet</button>
                </div>
            </form>
        </dialog>
    );
}
