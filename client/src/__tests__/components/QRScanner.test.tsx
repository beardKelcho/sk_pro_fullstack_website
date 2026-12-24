import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Html5Qrcode } from 'html5-qrcode';
import QRScanner from '@/components/admin/QRScanner';
import { processCaseQR } from '@/services/caseService';

const mockScan = jest.fn();
jest.mock('html5-qrcode', () => ({ Html5Qrcode: jest.fn() }));
jest.mock('@/services/qrCodeService', () => ({ useScanQRCode: () => ({ mutateAsync: mockScan }) }));
jest.mock('@/services/caseService', () => ({ processCaseQR: jest.fn() }));

function camera() {
  const device = { isScanning: false, start: jest.fn(), stop: jest.fn(), clear: jest.fn() };
  device.start.mockImplementation(async () => { device.isScanning = true; });
  device.stop.mockImplementation(async () => { device.isScanning = false; });
  (Html5Qrcode as jest.Mock).mockImplementation(() => device);
  return device;
}

afterEach(() => { jest.clearAllMocks(); jest.restoreAllMocks(); });

test('late permission response releases camera even when the modal was dismissed', async () => {
  const device = camera();
  let grant: () => void = () => { throw new Error('Camera not requested'); };
  device.start.mockImplementation(() => new Promise<void>(resolve => {
    grant = () => { device.isScanning = true; resolve(); };
  }));
  const view = render(<QRScanner />);
  fireEvent.click(screen.getByText('Kamerayı Başlat'));
  expect(screen.getByText('Kamerayı Başlat')).toBeDisabled();
  view.unmount();
  await act(async () => { grant(); });
  expect(device.stop).toHaveBeenCalledTimes(1);
  expect(device.clear).toHaveBeenCalledTimes(1);
});

test('manual input is usable after camera denial', async () => {
  const device = camera();
  device.start.mockRejectedValueOnce(new Error('Permission denied'));
  mockScan.mockResolvedValue({ equipment: { _id: 'item' } });
  const success = jest.fn();
  render(<QRScanner onScanSuccess={success} />);
  fireEvent.click(screen.getByText('Kamerayı Başlat'));
  await screen.findByText(/Kamera başlatılamadı/);
  const input = screen.getByPlaceholderText('QR kod içeriğini girin');
  fireEvent.change(input, { target: { value: 'serial' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
  expect(device.stop).not.toHaveBeenCalled();
});

test('duplicate camera frames produce a single scan and release the camera', async () => {
  const device = camera();
  mockScan.mockResolvedValue({ equipment: { _id: 'item' } });
  render(<QRScanner />);
  fireEvent.click(screen.getByText('Kamerayı Başlat'));
  await screen.findByText('Durdur');
  const decode = device.start.mock.calls[0][2];
  await act(async () => { decode('serial'); decode('serial'); });
  expect(mockScan).toHaveBeenCalledTimes(1);
  expect(device.stop).toHaveBeenCalledTimes(1);
});

test('equipment selection never dispatches a scanned case', async () => {
  render(<QRScanner />);
  fireEvent.change(screen.getByPlaceholderText('QR kod içeriğini girin'), { target: { value: 'CASE-ABC12345' } });
  fireEvent.click(screen.getByText('Tara'));
  await screen.findByText(/Kasa Yönetimi/);
  expect(mockScan).not.toHaveBeenCalled();
  expect(processCaseQR).not.toHaveBeenCalled();
});

test('a cancelled camera cannot start decoding a late frame in a reopened reader', async () => {
  const device = camera();
  const track = { readyState: 'live', stop: jest.fn() };
  const video = document.createElement('video');
  const decode = jest.fn();
  const rejectPlay = jest.fn();
  video.pause = jest.fn();
  video.onabort = jest.fn();
  video.play = () => new Promise<void>((_, reject) => rejectPlay.mockImplementation(reject));
  Object.defineProperty(video, 'srcObject', { value: { getTracks: () => [track] }, writable: true });
  device.start.mockImplementationOnce(async () => {
    document.querySelector('#qr-reader > div')!.append(video);
    video.addEventListener('playing', decode);
    void video.play();
  });
  render(<QRScanner />);
  fireEvent.click(screen.getByText('Kamerayı Başlat'));
  fireEvent.click(await screen.findByText('Durdur'));
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(video.srcObject).toBeNull();
  expect(video.onabort).toBeNull();
  expect(device.stop).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByText('Kamerayı Başlat')).toBeEnabled());
  fireEvent.click(screen.getByText('Kamerayı Başlat'));
  await screen.findByText('Durdur');
  await act(async () => {
    video.dispatchEvent(new Event('playing'));
    rejectPlay(new DOMException('Cancelled', 'AbortError'));
  });
  expect(decode).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Durdur')).toBeEnabled();
});
