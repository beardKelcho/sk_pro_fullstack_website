import { getDistrictsByCity } from '@/data/turkey-cities';

type Address = { address?: string; district?: string; city?: string };

export function addressFields(record: Address) {
  let { address = '', district = '', city = '' } = record;
  address = address || '';
  // Older forms appended the district and city, sometimes twice. Keep arbitrary
  // comma-separated street text intact unless the final pair is recognizable.
  if (!city && !district) {
    const parts = address.split(',').map(part => part.trim());
    const lastCity = parts[parts.length - 1];
    const lastDistrict = parts[parts.length - 2];
    if (lastDistrict && getDistrictsByCity(lastCity).includes(lastDistrict) &&
        address.endsWith(lastDistrict + ', ' + lastCity)) {
      city = lastCity;
      district = lastDistrict;
    }
  }
  if (city && district) {
    const suffix = district + ', ' + city;
    while (address === suffix || address.endsWith(', ' + suffix)) {
      address = address === suffix ? '' : address.slice(0, -suffix.length - 2);
    }
  }
  return { address, district: district || '', city: city || '' };
}

export function formatAddress(record: Address) {
  const { address, district, city } = addressFields(record);
  return [address, district, city].filter(Boolean).join(', ');
}
