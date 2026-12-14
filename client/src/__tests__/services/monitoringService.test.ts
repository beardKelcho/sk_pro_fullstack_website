import apiClient from '@/services/api/axios';
import { getMonitoringDashboard, getPerformanceMetrics, getApiResponseMetrics, getUserActivityMetrics } from '@/services/monitoringService';
jest.mock('@/services/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));

describe('Monitoring error handling', () => {
  it.each([getMonitoringDashboard, getPerformanceMetrics, getApiResponseMetrics, getUserActivityMetrics])('never substitutes fabricated metrics for failed requests', async (fetchMetrics) => {
    (apiClient.get as jest.Mock).mockRejectedValue({ response: { status: 404 } });
    await expect(fetchMetrics()).rejects.toThrow();
    (apiClient.get as jest.Mock).mockRejectedValue({ code: 'ERR_NETWORK' });
    await expect(fetchMetrics()).rejects.toThrow();
  });
});
