/**
 * Image URL utility functions
 * Centralized image URL construction logic
 * 
 * @module utils/imageUrl
 * @description Görsel URL'lerini oluşturmak için merkezi utility fonksiyonları
 * API endpoint'lerinden, image objelerinden veya ID'lerden tam URL oluşturur
 * 
 * @example
 * ```typescript
 * import { getImageUrl } from '@/utils/imageUrl';
 * 
 * // ID ile
 * const url1 = getImageUrl({ imageId: '123' });
 * 
 * // Image objesi ile
 * const url2 = getImageUrl({ image: { _id: '123', url: '/uploads/img.jpg' } });
 * 
 * // Fallback ile
 * const url3 = getImageUrl({ fallback: '/default-image.jpg' });
 * ```
 */

export interface ImageUrlOptions {
  imageId?: string;
  image?: {
    _id?: string;
    id?: string;
    url?: string;
    path?: string;
    filename?: string;
  };
  fallback?: string;
}

/**
 * API URL'den base URL'i çıkarır
 * @returns Base URL (API URL'den /api kısmı çıkarılmış)
 * @example
 * getBaseUrl() // "http://localhost:5001" (NEXT_PUBLIC_API_URL = "http://localhost:5001/api")
 */
export const getBaseUrl = (): string => {
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5001/api';
  return API_URL.endsWith('/api')
    ? API_URL.replace(/\/api$/, '')
    : API_URL.replace(/\/api\/?$/, '');
};

/**
 * Image object veya ID'den image URL'i oluşturur
 * @param options - Image URL seçenekleri
 * @param options.imageId - Image ID (öncelikli)
 * @param options.image - Image object (imageId yoksa kullanılır)
 * @param options.fallback - Fallback URL (hiçbiri yoksa)
 * @returns Image URL
 * @example
 * getImageUrl({ imageId: "123" }) // "/api/site-images/public/123/image"
 * getImageUrl({ image: { url: "/uploads/image.jpg" } }) // "http://localhost:5001/uploads/image.jpg"
 */
export const getImageUrl = (options: ImageUrlOptions | string | null | undefined): string => {
  if (!options) return '';

  const normalized: ImageUrlOptions = typeof options === 'string' ? { imageId: options } : options;
  const { imageId, image, fallback } = normalized;

  const url = image?.url || imageId;
  if (url && /^https?:\/\//i.test(url)) return url;

  const id = imageId || image?._id || image?.id;
  if (id && /^(?:[0-9a-f]{24}|[0-9]+)$/i.test(id)) {
    return `${getBaseUrl()}/api/site-images/public/${id}/image`;
  }

  const path = image?.url || image?.path || (imageId?.startsWith('/') ? imageId : undefined)
    || (image?.filename ? `/uploads/site-images/${image.filename}` : undefined);
  if (!path || path.startsWith('//')) return fallback || '';
  const relative = path.startsWith('/') ? path : `/${path}`;
  return relative.startsWith('/uploads/') || relative.startsWith('/api/') ? getBaseUrl() + relative : relative;
};
