import { http } from './http';

export interface Equipment {
  _id: string;
  name: string;
  type: string;
  quantity: number;
  trackingType: 'SERIALIZED' | 'BULK';
  model?: string;
  serialNumber?: string;
  status: 'AVAILABLE' | 'IN_USE' | 'RETURN_PENDING' | 'MAINTENANCE' | 'RETIRED' | 'MISSING';
  location?: string;
  purchaseDate?: string;
  notes?: string;
  responsibleUser?: {
    _id: string;
    name: string;
    email: string;
  };
  currentProject?: {
    _id: string;
    name: string;
    status: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentResponse {
  success: boolean;
  count: number;
  total: number;
  page: number;
  totalPages: number;
  equipment: Equipment[];
}

export interface SingleEquipmentResponse {
  success: boolean;
  equipment: Equipment;
}

export interface UpdateEquipmentData {
  name?: string;
  status?: Equipment['status'];
  location?: string;
  notes?: string;
}

/**
 * Tüm ekipmanları listele
 */
export const getEquipment = async (params?: {
  type?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
  sort?: string;
}): Promise<EquipmentResponse> => {
  const response = await http.get('/inventory/items', { params });
  const { data, pagination } = response.data;
  return { success: true, equipment: data.map(mapEquipment), count: data.length,
    total: pagination.total, page: pagination.page, totalPages: pagination.pages };

};

/**
 * Tek bir ekipmanın detaylarını getir
 */
export const getEquipmentById = async (id: string): Promise<SingleEquipmentResponse> => {
  const response = await http.get(`/inventory/items/${id}`);
  return { success: true, equipment: mapEquipment(response.data.data) };
};

/**
 * Ekipman güncelle
 */
export const updateEquipment = async (id: string, data: UpdateEquipmentData): Promise<SingleEquipmentResponse> => {
  const response = await http.put(`/inventory/items/${id}`, data);
  return { success: true, equipment: mapEquipment(response.data.data) };
};

type InventoryItem = Omit<Equipment, 'type' | 'location'> & {
  category?: { name?: string } | null;
  location?: string | { name?: string } | null;
};

function mapEquipment(item: InventoryItem): Equipment {
  return { ...item, type: item.category?.name || 'Diğer',
    location: typeof item.location === 'object' ? item.location?.name : item.location };
}
