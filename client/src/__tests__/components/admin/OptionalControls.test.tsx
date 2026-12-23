import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BulkActions from '@/components/admin/BulkActions';
import MediaPickerModal from '@/components/admin/media/MediaPickerModal';

jest.mock('@/hooks/useSiteContent', () => ({
  useSiteImages: () => ({ data: { images: [] }, isLoading: false }),
  useUploadSiteImage: () => ({ isPending: false }),
}));

it('seçilenler için yalnızca etkin işlemi çalıştırır ve seçimi temizler', async () => {
  const act = jest.fn();
  const clear = jest.fn();
  const user = userEvent.setup();
  render(<BulkActions selectedCount={1} totalCount={2} onSelectAll={jest.fn()} onDeselectAll={clear}
    actions={[{ label: 'Sil', onClick: act, disabled: true }, { label: 'İndir', onClick: act }]} />);
  await user.click(screen.getByRole('button', { name: 'Sil' }));
  expect(act).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'İndir' }));
  expect(act).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Seçimi Temizle' }));
  expect(clear).toHaveBeenCalledTimes(1);
});

it('boş medya kütüphanesinden yüklemeye geçer, geri döner ve kapanır', async () => {
  const close = jest.fn();
  const user = userEvent.setup();
  render(<MediaPickerModal isOpen onClose={close} onSelect={jest.fn()} />);
  const press = (name: string) => user.click(screen.getByRole('button', { name }));
  await press('Hemen Yükle');
  expect(screen.getByText('Yeni içerik yükleyin.')).toBeVisible();
  await press('Medya Kütüphanesi');
  expect(screen.getByText('Hemen Yükle')).toBeVisible();
  await press('Yeni Yükle');
  expect(screen.getByText('Yeni içerik yükleyin.')).toBeVisible();
  await press('Medya seçiciyi kapat');
  expect(close).toHaveBeenCalledTimes(1);
});
