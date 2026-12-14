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

test('cancelled case assignment does not change inventory', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<QRScanner />);
  fireEvent.change(screen.getByPlaceholderText('QR kod içeriğini girin'), { target: { value: 'CASE-123' } });
  fireEvent.click(screen.getByText('Tara'));
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(processCaseQR).not.toHaveBeenCalled();
});
