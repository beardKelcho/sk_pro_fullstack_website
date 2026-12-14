'use client';

import logger from '@/utils/logger';

import { useState, useRef, useEffect } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { useScanQRCode } from '@/services/qrCodeService';
import { processCaseQR } from '@/services/caseService';
import { toast } from 'react-toastify';

interface QRScannerProps {
  onScanSuccess?: (result: any) => void;
  onClose?: () => void;
  action?: 'VIEW' | 'CHECK_IN' | 'CHECK_OUT' | 'MAINTENANCE' | 'OTHER';
  relatedItem?: string; // Proje ID veya Maintenance ID
  relatedItemType?: 'Project' | 'Maintenance' | 'Other';
  notes?: string;
  location?: string;
}

export default function QRScanner({
  onScanSuccess,
  onClose,
  action = 'VIEW',
  relatedItem,
  relatedItemType,
  notes,
  location
}: QRScannerProps) {
  const [isScanning, setIsScanning] = useState(false);
  const [changingCamera, setChangingCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const processing = useRef(false);
  const scanMutation = useScanQRCode();

  const release = async (scanner: Html5Qrcode) => {
    try {
      if (scanner.isScanning) await scanner.stop();
      scanner.clear();
    } catch (err) {
      logger.error('Kamera kapatılamadı', err);
    }
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner?.isScanning) void release(scanner);
    };
  }, []);

  const startScanning = async () => {
    if (scannerRef.current || processing.current || changingCamera) return;
    setChangingCamera(true);
    setError(null);
    try {
      const scanner = new Html5Qrcode('qr-reader');
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: (width, height) => {
          const size = Math.min(250, Math.floor(Math.min(width, height) * 0.85));
          return { width: size, height: size };
        } },
        decoded => {
          if (scannerRef.current === scanner) void handleQRCodeScanned(decoded);
        },
        undefined
      );
      // A user may dismiss the dialog while the browser asks for permission.
      if (scannerRef.current !== scanner) {
        if (scanner.isScanning) await release(scanner);
        return;
      }
      setIsScanning(true);
    } catch {
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) await release(scanner);
      if (alive.current) setError('Kamera başlatılamadı. İzni kontrol edin veya kodu elle girin.');
    } finally {
      if (alive.current) setChangingCamera(false);
    }
  };

  const stopScanning = async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    setChangingCamera(true);
    await release(scanner);
    if (alive.current) {
      setIsScanning(false);
      setChangingCamera(false);
    }
  };

  const parseQRContent = (content: string): string => {
    try {
      const parsed = JSON.parse(content);
      // Check for common ID fields
      if (parsed.id) return parsed.id;
      if (parsed._id) return parsed._id;
      if (parsed.equipmentId) return parsed.equipmentId;
      // If it's an object but no obvious ID, maybe return stringified or just the content?
      // For now, if we can't find an ID, we might want to return the original content assuming it handles serials
      return content;
    } catch (e) {
      // Not JSON, return as is
      return content;
    }
  };

  const handleQRCodeScanned = async (qrContent: string) => {
    if (processing.current) return;
    processing.current = true;
    setBusy(true);
    try {
      // Scanner'ı durdur
      await stopScanning();

      // Parse content (e.g., extract ID from JSON)
      if (!alive.current) return;
      const cleanContent = parseQRContent(qrContent.trim());
      if (typeof cleanContent !== 'string' || !cleanContent.trim()) {
        setError('Geçerli bir ekipman kodu girin.');
        return;
      }
      logger.info('QR Parsed', { original: qrContent, parsed: cleanContent });

      // Kasa QR Code check (CASE- ile başlıyorsa)
      if (typeof cleanContent === 'string' && cleanContent.startsWith('CASE-')) {
        if (!window.confirm('Bu kasadaki ekipmanlar kasaya bağlı projeye hemen atanacak. Devam edilsin mi?')) return;
        await processCaseQR(cleanContent);
        toast.success('Kasa başarıyla işlendi ve projeye atandı!');
        if (onScanSuccess) onScanSuccess({ success: true, isCase: true, qr: cleanContent });
        if (onClose) onClose();
        return;
      }

      // Normal ekipman QR kod tarama
      const result = await scanMutation.mutateAsync({
        qrContent: cleanContent,
        action,
        relatedItem,
        relatedItemType,
        notes,
        location,
      });

      if (!result.equipment) {
        setError('Bu bir ekipman etiketi değil. Lütfen ekipman QR kodunu tarayın.');
        return;
      }
      setError(null);

      if (onScanSuccess) {
        onScanSuccess(result);
      }

      if (onClose) {
        onClose();
      }
    } catch (err: any) {
      logger.error('Scan Error:', err);
      toast.error(err.response?.data?.message || err.message || 'QR kod taranırken bir hata oluştu');
    } finally {
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  };



  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-75">
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full mx-4">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">QR Kod Tarama</h2>
          <button
            type="button"
            aria-label="QR tarayıcıyı kapat"
            disabled={busy}
            onClick={() => {
              void stopScanning();
              if (onClose) onClose();
            }}
            className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-100 dark:bg-red-900 rounded text-red-700 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="mb-4">
          <div id="qr-reader" className="w-full rounded-lg overflow-hidden"></div>
        </div>

        <div className="flex gap-2 mb-4">
          {!isScanning ? (
            <button
              type="button"
              disabled={busy || changingCamera}
              onClick={startScanning}
              className="flex-1 bg-black text-white px-4 py-2 rounded hover:bg-gray-800"
            >
              Kamerayı Başlat
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || changingCamera}
              onClick={stopScanning}
              className="flex-1 bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
            >
              Durdur
            </button>
          )}
        </div>

        <div className="border-t pt-4">
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Manuel Giriş:</p>
          <div className="flex gap-2">
            <input
              type="text"
              name="qrContent"
              disabled={busy}
              placeholder="QR kod içeriğini girin"
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded dark:bg-gray-700 dark:text-white"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  // Get value properly from input
                  const val = (e.currentTarget as HTMLInputElement).value;
                  if (val.trim()) {
                    handleQRCodeScanned(val.trim());
                  } else {
                    toast.error('Lütfen QR kod içeriğini girin');
                  }
                }
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                // Find sibling input
                const input = (e.currentTarget.previousElementSibling as HTMLInputElement);
                if (input && input.value.trim()) {
                  handleQRCodeScanned(input.value.trim());
                } else {
                  toast.error('Lütfen QR kod içeriğini girin');
                }
              }}
              className="bg-black text-white px-4 py-2 rounded hover:bg-gray-800 disabled:opacity-50"
            >
              {busy ? 'Taranıyor...' : 'Tara'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
