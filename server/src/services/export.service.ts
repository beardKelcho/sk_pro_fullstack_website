import { Equipment, Project, Task, Client, Maintenance, User } from '../models';
import { AppError } from '../types/common';
import { InventoryRelations, withDisplayLocation } from '../utils/inventoryLocation';
// Helper: Get data based on type
export const getDataByType = async (type: string, filter: Record<string, unknown> = {}) => {
  switch (type) {
    case 'inventory':
    case 'equipment': {
      const items = await Equipment.find(filter).populate('category', 'name')
        .populate<Pick<InventoryRelations, 'location'>>('location', 'name')
        .populate<Pick<InventoryRelations, 'currentProject'>>('currentProject', 'name location').lean();
      return {
        data: items.map(item => ({
          ...withDisplayLocation(item), currentProject: item.currentProject?._id,
        })),
        headers: ['Ad', 'Kategori', 'Marka', 'Model', 'Takip Tipi', 'Miktar', 'Seri No', 'QR Kod', 'Durum', 'Konum', 'Proje ID', 'Notlar'],
        fields: ['name', 'category.name', 'brand', 'model', 'trackingType', 'quantity', 'serialNumber', 'qrCode', 'status', 'location.name', 'currentProject', 'notes'],
        filename: 'equipment'
      };
    }
    case 'projects':
      return {
        data: await Project.find(filter).populate('client', 'name email').populate('team', 'name email').lean(),
        headers: ['Ad', 'Açıklama', 'Müşteri', 'Başlangıç', 'Bitiş', 'Durum', 'Konum', 'Bütçe'],
        fields: ['name', 'description', 'client.name', 'startDate', 'endDate', 'status', 'location', 'budget'],
        filename: 'projects'
      };
    case 'tasks':
      return {
        data: await Task.find(filter).populate('project', 'name').populate('assignedTo', 'name email').lean(),
        headers: ['Başlık', 'Açıklama', 'Proje', 'Atanan', 'Durum', 'Öncelik', 'Son Tarih'],
        fields: ['title', 'description', 'project.name', 'assignedTo.name', 'status', 'priority', 'dueDate'],
        filename: 'tasks'
      };
    case 'clients':
      return {
        data: await Client.find(filter).lean(),
        headers: ['Ad', 'Email', 'Telefon', 'Adres', 'Notlar', 'İlçe', 'İl'],
        fields: ['name', 'email', 'phone', 'address', 'notes', 'district', 'city'],
        filename: 'clients'
      };
    case 'maintenance':
      return {
        data: await Maintenance.find(filter).populate('equipment', 'name type').populate('assignedTo', 'name email').lean(),
        headers: ['Ekipman', 'Tip', 'Öncelik', 'Açıklama', 'Planlanan Tarih', 'Durum', 'Atanan', 'Maliyet'],
        fields: ['equipment.name', 'type', 'priority', 'description', 'scheduledDate', 'status', 'assignedTo.name', 'cost'],
        filename: 'maintenance'
      };
    case 'users':
      return {
        /** Hassas alanları export'tan hariç tut */
        data: await User.find(filter).select('-password -twoFactorSecretHash -backupCodes').lean(),
        headers: ['Ad', 'Email', 'Rol', 'Departman', 'Telefon', 'Durum'],
        fields: ['name', 'email', 'role', 'department', 'phone', 'status'],
        filename: 'users'
      };
    default:
      throw new AppError('Geçersiz veri tipi', 400);
  }
};
