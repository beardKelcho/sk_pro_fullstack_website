/**
 * Monitoring Service
 * Production monitoring ve performance metrics için
 * 
 * @module services/monitoringService
 * @description Performance metrics, API response times, user activity tracking
 */

import apiClient from './api/axios';
import { useQuery } from '@tanstack/react-query';
import { CacheStrategies, QueryKeys } from '@/config/queryConfig';

/**
 * Performance metrikleri interface'i
 * @interface PerformanceMetrics
 */
export interface PerformanceMetrics {
  pageLoadTime: number;
  apiResponseTime: number;
  renderTime: number;
  memoryUsage?: number;
  cpuUsage?: number;
}

/**
 * API response time metrikleri
 * @interface ApiResponseMetrics
 */
export interface ApiResponseMetrics {
  endpoint: string;
  method: string;
  responseTime: number;
  statusCode: number;
  timestamp: string;
  error?: string;
}

/**
 * User activity metrikleri
 * @interface UserActivityMetrics
 */
export interface UserActivityMetrics {
  userId: string;
  sessionId: string;
  pageViews: number;
  actions: number;
  duration: number;
  timestamp: string;
}

/**
 * Monitoring dashboard verileri
 * @interface MonitoringDashboardData
 */
export interface MonitoringDashboardData {
  performance: {
    averagePageLoadTime: number | null;
    averageApiResponseTime: number;
    p95PageLoadTime: number | null;
    p95ApiResponseTime: number;
  };
  apiMetrics: {
    totalRequests: number;
    successRate: number;
    errorRate: number;
    averageResponseTime: number;
    slowestEndpoints: Array<{
      endpoint: string;
      averageTime: number;
      requestCount: number;
    }>;
  };
  userActivity: {
    activeUsers: number;
    totalSessions: number;
    averageSessionDuration: number;
    topPages: Array<{
      path: string;
      views: number;
    }>;
  };
  errors: {
    totalErrors: number;
    errorRate: number;
    topErrors: Array<{
      message: string;
      count: number;
      lastOccurred: string;
    }>;
  };
  database?: {
    status: 'connected' | 'disconnected' | string;
    slowestQueries?: Array<{
      query: string;
      averageTime: number;
      maxTime: number;
      count: number;
    }>;
  };
  rateLimiting?: {
    config: {
      windowMs: number;
      generalMax: number;
      authMax: number;
      uploadMax: number;
      exportMax: number;
    };
    totalRateLimited: number;
    topRateLimitedEndpoints: Array<{ endpoint: string; count: number }>;
  };
}

/**
 * Performance metriklerini API'den çeker
 * 
 * @param timeRange - Zaman aralığı (hours, days, weeks)
 * @param startDate - Başlangıç tarihi (opsiyonel)
 * @param endDate - Bitiş tarihi (opsiyonel)
 * @returns Performance metrikleri
 * @throws {Error} API hatası durumunda
 * 
 * @example
 * ```typescript
 * const metrics = await getPerformanceMetrics('24h');
 * logger.info(metrics.averagePageLoadTime);
 * ```
 */
export const getPerformanceMetrics = async (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  startDate?: string,
  endDate?: string
): Promise<PerformanceMetrics[]> => {
  try {
    const params: Record<string, string> = { timeRange };
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;

    const res = await apiClient.get('/monitoring/performance', { params });
    return res.data.metrics || [];
  } catch (error: unknown) {
    throw new Error('Performance metrikleri alınamadı');
  }
};

/**
 * API response time metriklerini çeker
 * 
 * @param timeRange - Zaman aralığı
 * @param endpoint - Belirli endpoint (opsiyonel)
 * @returns API response time metrikleri
 * @throws {Error} API hatası durumunda
 * 
 * @example
 * ```typescript
 * const apiMetrics = await getApiResponseMetrics('24h');
 * logger.info(apiMetrics[0].responseTime);
 * ```
 */
export const getApiResponseMetrics = async (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  endpoint?: string
): Promise<ApiResponseMetrics[]> => {
  try {
    const params: Record<string, string> = { timeRange };
    if (endpoint) params.endpoint = endpoint;

    const res = await apiClient.get('/monitoring/api-metrics', { params });
    return res.data.metrics || [];
  } catch (error: unknown) {
    throw new Error('API metrikleri alınamadı');
  }
};

/**
 * User activity metriklerini çeker
 * 
 * @param timeRange - Zaman aralığı
 * @param userId - Belirli kullanıcı (opsiyonel)
 * @returns User activity metrikleri
 * @throws {Error} API hatası durumunda
 * 
 * @example
 * ```typescript
 * const activity = await getUserActivityMetrics('24h');
 * logger.info(activity[0].pageViews);
 * ```
 */
export const getUserActivityMetrics = async (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  userId?: string
): Promise<UserActivityMetrics[]> => {
  try {
    const params: Record<string, string> = { timeRange };
    if (userId) params.userId = userId;

    const res = await apiClient.get('/monitoring/user-activity', { params });
    return res.data.metrics || [];
  } catch (error: unknown) {
    throw new Error('User activity metrikleri alınamadı');
  }
};

/**
 * Monitoring dashboard verilerini çeker
 * Tüm metrikleri tek seferde getirir
 * 
 * @param timeRange - Zaman aralığı
 * @returns Monitoring dashboard verileri
 * @throws {Error} API hatası durumunda
 * 
 * @example
 * ```typescript
 * const dashboard = await getMonitoringDashboard('24h');
 * logger.info(dashboard.performance.averagePageLoadTime);
 * logger.info(dashboard.apiMetrics.successRate);
 * ```
 */
export const getMonitoringDashboard = async (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h'
): Promise<MonitoringDashboardData> => {
  try {
    const res = await apiClient.get('/monitoring/dashboard', {
      params: { timeRange },
    });
    return res.data;
  } catch (error: unknown) {
    throw new Error('Monitoring dashboard verileri alınamadı');
  }
};

/**
 * React Query hook - Performance metriklerini getirir
 * 
 * @param timeRange - Zaman aralığı
 * @param startDate - Başlangıç tarihi (opsiyonel)
 * @param endDate - Bitiş tarihi (opsiyonel)
 * @returns React Query hook sonucu
 */
export const usePerformanceMetrics = (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  startDate?: string,
  endDate?: string
) => {
  return useQuery({
    queryKey: [...QueryKeys.monitoring.performance(timeRange), startDate, endDate],
    queryFn: () => getPerformanceMetrics(timeRange, startDate, endDate),
    ...CacheStrategies.monitoring,
  });
};

/**
 * React Query hook - API response metriklerini getirir
 * 
 * @param timeRange - Zaman aralığı
 * @param endpoint - Belirli endpoint (opsiyonel)
 * @returns React Query hook sonucu
 */
export const useApiResponseMetrics = (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  endpoint?: string
) => {
  return useQuery({
    queryKey: [...QueryKeys.monitoring.apiMetrics(timeRange), endpoint],
    queryFn: () => getApiResponseMetrics(timeRange, endpoint),
    ...CacheStrategies.monitoring,
  });
};

/**
 * React Query hook - User activity metriklerini getirir
 * 
 * @param timeRange - Zaman aralığı
 * @param userId - Belirli kullanıcı (opsiyonel)
 * @returns React Query hook sonucu
 */
export const useUserActivityMetrics = (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h',
  userId?: string
) => {
  return useQuery({
    queryKey: [...QueryKeys.monitoring.userActivity(timeRange), userId],
    queryFn: () => getUserActivityMetrics(timeRange, userId),
    ...CacheStrategies.monitoring,
  });
};

/**
 * React Query hook - Monitoring dashboard verilerini getirir
 * 
 * @param timeRange - Zaman aralığı
 * @returns React Query hook sonucu
 */
export const useMonitoringDashboard = (
  timeRange: '1h' | '24h' | '7d' | '30d' = '24h'
) => {
  return useQuery({
    queryKey: QueryKeys.monitoring.dashboard(timeRange),
    queryFn: () => getMonitoringDashboard(timeRange),
    ...CacheStrategies.monitoring,
  });
};
