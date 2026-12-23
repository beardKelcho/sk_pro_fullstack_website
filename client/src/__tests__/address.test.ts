import { addressFields, formatAddress } from '@/utils/address';
import { turkeyCities, searchCities, searchDistricts } from '@/data/turkey-cities';

describe('Adres alanları', () => {
  it('eski formda iki kez eklenmiş konumu tek kez gösterir', () => {
    const legacy = { address: 'Sokak 3, No 7, Bornova, İzmir, Bornova, İzmir' };
    const fields = addressFields(legacy);
    expect(fields).toEqual({ address: 'Sokak 3, No 7', district: 'Bornova', city: 'İzmir' });
    expect(formatAddress(fields)).toBe('Sokak 3, No 7, Bornova, İzmir');
    expect(addressFields({ address: 'Bornova, İzmir' }).address).toBe('');
    expect(formatAddress({ ...fields, address: legacy.address })).toBe(formatAddress(fields));
  });

  it('serbest metindeki virgülleri ve daha önce ayrı kaydedilen alanları korur', () => {
    const text = 'B Blok, Apartman, İzmir';
    expect(formatAddress({ address: text })).toBe(text);
    expect(addressFields({ address: 'Bornova, İzmir', city: 'Ankara', district: 'Çankaya' }).address).toBe('Bornova, İzmir');
    expect(formatAddress({ address: 'A', city: 'Bursa' })).toBe('A, Bursa');
  });

  it('her il için ilçe sunar ve Türkçe harfleri arar', () => {
    expect(new Set(turkeyCities.map(city => city.name)).size).toBe(81);
    expect(turkeyCities.every(city => city.districts.length > 0)).toBe(true);
    expect(searchCities('izmir')[0].name).toBe('İzmir');
    expect(searchDistricts('bursa', 'nilüfer')).toContain('Nilüfer');
  });
});
