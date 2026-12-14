/**
 * Maintenance Service Tests
 */

import {
  createMaintenance,
  deleteMaintenance,
  getAllMaintenance,
  getMaintenanceById,
  mapBackendMaintenancePriorityToFrontend,
  mapBackendMaintenanceStatusToFrontend,
  mapBackendMaintenanceTypeToFrontend,
  mapFrontendMaintenancePriorityToBackend,
  mapFrontendMaintenanceStatusToBackend,
  mapFrontendMaintenanceTypeToBackend,
  updateMaintenance,
} from '@/services/maintenanceService';
import axios from '@/services/api/axios';

jest.mock('@/services/api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() } }));
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('Maintenance Service', () => {
  const mockMaintenance = {
    _id: '1',
    equipment: 'equipment1',
    type: 'ROUTINE' as const,
    description: 'Test Maintenance',
    scheduledDate: '2024-01-15',
    status: 'SCHEDULED' as const,
    assignedTo: 'user1',
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getAllMaintenance', () => {
    it('should fetch all maintenance records', async () => {
      const mockResponse = {
        data: {
          success: true,
          data: [mockMaintenance],
          total: 1,
        },
      };

      mockedAxios.get.mockResolvedValue(mockResponse);

      const result = await getAllMaintenance();

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.get).toHaveBeenCalledWith('/maintenance', expect.any(Object));
    });

    it('should fetch maintenance with filters', async () => {
      const mockResponse = {
        data: {
          success: true,
          data: [mockMaintenance],
          total: 1,
        },
      };

      mockedAxios.get.mockResolvedValue(mockResponse);

      const result = await getAllMaintenance({
        status: 'SCHEDULED',
        type: 'ROUTINE',
        priority: 'HIGH',
        search: 'kamera',
        page: 1,
        limit: 10,
      });

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        '/maintenance',
        expect.objectContaining({
          params: expect.objectContaining({
            status: 'SCHEDULED',
            type: 'ROUTINE',
            priority: 'HIGH',
            search: 'kamera',
            page: 1,
            limit: 10,
          }),
        })
      );
    });

    it('should handle errors', async () => {
      mockedAxios.get.mockRejectedValue(new Error('Network error'));

      await expect(getAllMaintenance()).rejects.toThrow();
    });
  });

  describe('getMaintenanceById', () => {
    it('should fetch maintenance by id', async () => {
      const mockResponse = {
        data: {
          success: true,
          maintenance: mockMaintenance,
        },
      };

      mockedAxios.get.mockResolvedValue(mockResponse);

      const result = await getMaintenanceById('1');

      expect(result).toEqual(mockMaintenance);
      expect(mockedAxios.get).toHaveBeenCalledWith('/maintenance/1');
    });

    it('should handle errors', async () => {
      mockedAxios.get.mockRejectedValue(new Error('Not found'));

      await expect(getMaintenanceById('1')).rejects.toThrow();
    });
  });

  describe('createMaintenance', () => {
    it('should create a new maintenance record', async () => {
      const newMaintenance = {
        equipment: 'equipment1',
        type: 'ROUTINE' as const,
        description: 'New Maintenance',
        scheduledDate: '2024-01-20',
        status: 'SCHEDULED' as const,
        assignedTo: 'user1',
      };

      const mockResponse = {
        data: {
          success: true,
          maintenance: { ...newMaintenance, _id: '2' },
        },
      };

      mockedAxios.post.mockResolvedValue(mockResponse);

      const result = await createMaintenance(newMaintenance);

      expect(result).toEqual(mockResponse.data.maintenance);
      expect(mockedAxios.post).toHaveBeenCalledWith('/maintenance', newMaintenance);
    });

    it('should handle errors', async () => {
      mockedAxios.post.mockRejectedValue(new Error('Validation error'));

      await expect(createMaintenance({} as any)).rejects.toThrow();
    });
  });

  describe('updateMaintenance', () => {
    it('should update a maintenance record', async () => {
      const updatedMaintenance = {
        ...mockMaintenance,
        status: 'COMPLETED' as const,
      };

      const mockResponse = {
        data: {
          success: true,
          maintenance: updatedMaintenance,
        },
      };

      mockedAxios.put.mockResolvedValue(mockResponse);

      const result = await updateMaintenance('1', { status: 'COMPLETED' });

      expect(result).toEqual(updatedMaintenance);
      expect(mockedAxios.put).toHaveBeenCalledWith('/maintenance/1', { status: 'COMPLETED' });
    });

    it('should handle errors', async () => {
      mockedAxios.put.mockRejectedValue(new Error('Not found'));

      await expect(updateMaintenance('1', {})).rejects.toThrow();
    });
  });

  describe('deleteMaintenance', () => {
    it('should delete a maintenance record', async () => {
      const mockResponse = {
        data: {
          success: true,
          message: 'Maintenance deleted',
        },
      };

      mockedAxios.delete.mockResolvedValue(mockResponse);

      await deleteMaintenance('1');

      expect(mockedAxios.delete).toHaveBeenCalledWith('/maintenance/1');
    });

    it('should handle errors', async () => {
      mockedAxios.delete.mockRejectedValue(new Error('Not found'));

      await expect(deleteMaintenance('1')).rejects.toThrow();
    });
  });

  describe('mapping helpers', () => {
    it('should map backend maintenance values to frontend labels', () => {
      expect(mapBackendMaintenanceTypeToFrontend('ROUTINE')).toBe('Periyodik Bakım');
      expect(mapBackendMaintenanceStatusToFrontend('IN_PROGRESS')).toBe('Devam Ediyor');
      expect(mapBackendMaintenancePriorityToFrontend('URGENT')).toBe('Acil');
    });

    it('should map frontend labels to backend maintenance values', () => {
      expect(mapFrontendMaintenanceTypeToBackend('Periyodik')).toBe('ROUTINE');
      expect(mapFrontendMaintenanceTypeToBackend('Kalibrasyon')).toBe('INSPECTION');
      expect(mapFrontendMaintenanceStatusToBackend('Tamamlandı')).toBe('COMPLETED');
      expect(mapFrontendMaintenancePriorityToBackend('Yüksek')).toBe('HIGH');
    });

    it('should provide safe defaults for optional maintenance fields', () => {
      expect(mapBackendMaintenancePriorityToFrontend(undefined)).toBe('Orta');
      expect(mapFrontendMaintenancePriorityToBackend('Bilinmiyor')).toBeUndefined();
    });
  });
});
