import uploadService from '../../services/upload.service';
import { uploadToCloudinary, deleteFromCloudinary } from '../../services/cloudinaryService';
import { uploadToS3, deleteFromS3 } from '../../services/s3Service';
import { isCloudStorage } from '../../config/storage';

jest.mock('../../config/storage', () => ({
  isCloudStorage: jest.fn(),
}));

jest.mock('../../services/cloudinaryService', () => ({
  uploadToCloudinary: jest.fn(),
  deleteFromCloudinary: jest.fn(),
}));

jest.mock('../../services/s3Service', () => ({
  uploadToS3: jest.fn(),
  deleteFromS3: jest.fn(),
}));

jest.mock('../../utils/logger', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
}));

const originalProvider = process.env.STORAGE_TYPE;
afterEach(() => {
  if (originalProvider == null) delete process.env.STORAGE_TYPE;
  else process.env.STORAGE_TYPE = originalProvider;
});

describe('UploadService.deleteFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('full public_id verildiginde cloudinary silmeyi path uzerinden yapar', async () => {
    process.env.STORAGE_TYPE = 'cloudinary';
    (isCloudStorage as jest.Mock).mockReturnValue(true);

    await uploadService.deleteFile('hero/banner-image.jpg', 'project');

    expect(deleteFromCloudinary).toHaveBeenCalledWith('hero/banner-image.jpg', 'image');
  });

  it('yalnizca filename verildiginde kategori ile storage target olusturur', async () => {
    process.env.STORAGE_TYPE = 's3';
    (isCloudStorage as jest.Mock).mockReturnValue(true);

    await uploadService.deleteFile('banner-image.jpg', 'hero');

    expect(deleteFromS3).toHaveBeenCalledWith('hero/banner-image.jpg');
  });
});

describe('Dosya yöneticisinin bulut kayıtları', () => {
  it.each(['cloudinary', 's3'])('%s yüklemesini listeler ve sağlayıcı silme işlemi başarılı olunca kaydı kaldırır', async provider => {
    process.env.STORAGE_TYPE = provider;
    (isCloudStorage as jest.Mock).mockReturnValue(true);
    const file = { originalname: 'Sahne[2].mp4', mimetype: 'video/mp4', size: 4, buffer: Buffer.from('test') } as Express.Multer.File;
    const target = 'videos/abc123';
    const url = 'https://example.com/video.mp4';
    (uploadToCloudinary as jest.Mock).mockResolvedValue({ public_id: target, resource_type: 'video', secure_url: url });
    (uploadToS3 as jest.Mock).mockResolvedValue({ key: target, url });
    await uploadService.uploadFile(file, 'videos', undefined, true);
    const list = await uploadService.listFiles('videos', 1, 10, 'sahne[2]');
    expect(list.total).toBe(1);
    expect(list.files[0]).toMatchObject({ filename: 'abc123', url, path: target, type: 'video' });
    expect((await uploadService.listFiles('general')).total).toBe(0);
    const remove = provider === 's3' ? deleteFromS3 : deleteFromCloudinary;
    (remove as jest.Mock).mockRejectedValueOnce(new Error('Geçici hata')).mockResolvedValueOnce(undefined);
    await expect(uploadService.deleteManagedFile('abc123', 'videos')).rejects.toThrow('Geçici hata');
    expect((await uploadService.listFiles()).total).toBe(1);
    await uploadService.deleteManagedFile('abc123', 'videos');
    if (provider === 's3') expect(remove).toHaveBeenCalledWith(target);
    else expect(remove).toHaveBeenCalledWith(target, 'video');
    expect((await uploadService.listFiles()).total).toBe(0);
  });
});
