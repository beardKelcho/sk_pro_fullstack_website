'use client';

import logger from '@/utils/logger';

import { useState, useRef, useEffect } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { useScanQRCode } from '@/services/qrCodeService';
import { parseQRContent } from '@/utils/qrContent';
import { toast } from 'react-toastify';

let cameraSequence = 0;

type CameraSession = {
  scanner: Html5Qrcode;
  host: HTMLDivElement;
  cancelled: boolean;
};

// html5-qrcode starts playback before its isScanning flag is set. During
// that gap stop() expects a canvas that doesn't exist yet, and the library
// doesn't handle the rejection of play() when the user closes the dialog.
function createCamera(parent: HTMLDivElement, onPlaybackError: () => void): CameraSession {
  const host = document.createElement('div');
  host.id = `qr-camera-${++cameraSequence}`;
  parent.replaceChildren(host);
  const session = { host, scanner: new Html5Qrcode(host.id), cancelled: false };
  // Only intercept the video appended to this session, never other media.
  const append = host.append.bind(host);
  host.append = (...nodes) => {
    for (const node of nodes) {
      if (!(node instanceof HTMLVideoElement)) continue;
      // A queued first frame must not start decoding on a detached host.
      node.addEventListener('playing', event => {
        if (session.cancelled) event.stopImmediatePropagation();
      }, { capture: true });
      const play = node.play.bind(node);
      node.play = () => {
        const pending = play();
        pending?.catch(() => {
          if (!session.cancelled) onPlaybackError();
        });
        return pending;
      };
    }
    append(...nodes);
  };
  return session;
}

async function release(session: CameraSession) {
  session.cancelled = true;
  const { scanner, host } = session;
  const video = host.querySelector('video');
  const stream = video?.srcObject;
  // The library throws on abort. Disconnect its callbacks only for a
  // deliberate shutdown, before clearing srcObject triggers that event.
  if (video) {
    video.onabort = null;
    video.onerror = null;
  }
  try {
    if (scanner.isScanning) {
      await scanner.stop();
      scanner.clear();
    }
  } catch (err) {
    logger.error('Kamera kapatılamadı', err);
  } finally {
    if (video && stream) {
      video.pause();
      video.srcObject = null;
    }
    if (stream && 'getTracks' in stream) {
      stream.getTracks().forEach(track => {
        if (track.readyState !== 'ended') track.stop();
      });
    }
    host.remove();
  }
}

interface QRScannerProps {
  onCaseLookup?: (code: string) => void;
  onCaseScan?: (code: string) => Promise<boolean>;
  onProjectScan?: (id: string) => void;
  onScanSuccess?: (result: any) => void;
  onClose?: () => void;
  action?: 'VIEW' | 'CHECK_IN' | 'CHECK_OUT' | 'MAINTENANCE' | 'OTHER';
  relatedItem?: string; // Proje ID veya Maintenance ID
  relatedItemType?: 'Project' | 'Maintenance' | 'Other';
  notes?: string;
  location?: string;
}

export default function QRScanner({
  onCaseLookup,
  onCaseScan,
  onProjectScan,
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
  const reader = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<CameraSession | null>(null);
  const processing = useRef(false);
  const scanMutation = useScanQRCode();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) void release(scanner);
    };
  }, []);

  const startScanning = async () => {
    if (!reader.current || scannerRef.current || processing.current || changingCamera) return;
    setChangingCamera(true);
    setError(null);
    let session: CameraSession | undefined;
    try {
      const camera = createCamera(reader.current, () => {
        if (scannerRef.current !== camera) return;
        setError('Kamera görüntüsü başlatılamadı. Tekrar deneyin veya kodu elle girin.');
        void stopScanning();
      });
      session = camera;
      scannerRef.current = camera;
      await camera.scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: (width, height) => {
          const size = Math.min(250, Math.floor(Math.min(width, height) * 0.85));
          return { width: size, height: size };
        } },
        decoded => {
          if (scannerRef.current === camera) void handleQRCodeScanned(decoded);
        },
        undefined
      );
      // A user may dismiss the dialog while the browser asks for permission.
      if (scannerRef.current !== camera) {
        await release(camera);
        return;
      }
      setIsScanning(true);
    } catch {
      if (session && scannerRef.current !== session) return;
      scannerRef.current = null;
      if (session) await release(session);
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
      setError(null);
      if (onCaseScan) {
        if (!/^CASE-[A-Z0-9]+$/i.test(cleanContent)) {
          setError('Kasa etiketindeki CASE kodunu okutun.');
          return;
        }
        if (await onCaseScan(cleanContent.toUpperCase())) onClose?.();
        return;
      }
      if (/^CASE-[A-Z0-9]{8}$/i.test(cleanContent)) {
        if (onCaseLookup) {
          onCaseLookup(cleanContent.toUpperCase());
          onClose?.();
          return;
        }
        setError('Kasa çıkışı için Kasa Yönetimi sayfasında Kasa QR Tara düğmesini kullanın.');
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

      if (!result.equipment && onProjectScan && result.relatedItemType === 'Project' && result.relatedInfo?._id) {
        onProjectScan(result.relatedInfo._id);
        onClose?.();
        return;
      }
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
      setError(err.response?.data?.message || err.message || 'QR kod taranırken bir hata oluştu');
    } finally {
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  };



  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-75">
      <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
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
          <div role="alert" className="mb-4 p-3 bg-red-100 dark:bg-red-900 rounded text-red-700 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="mb-4">
          <div ref={reader} id="qr-reader" className="w-full rounded-lg overflow-hidden"></div>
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
              className="min-w-0 flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded dark:bg-gray-700 dark:text-white"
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
