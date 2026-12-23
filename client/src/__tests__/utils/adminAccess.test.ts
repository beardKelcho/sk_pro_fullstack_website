import { canOpenAdminPath } from '@/config/adminAccess';
import { Permission, Role } from '@/config/permissionCore';
import { getUserOptions } from '@/services/userService';
import apiClient from '@/services/api/axios';

jest.mock('@/services/api/axios', () => ({ get: jest.fn() }));

describe('Panel yolları', () => {
  it.each([
    [Role.ADMIN, true, true, true],
    [Role.FIRMA_SAHIBI, true, true, true],
    [Role.PROJE_YONETICISI, true, false, true],
    [Role.DEPO_SORUMLUSU, false, true, true],
    [Role.TEKNISYEN, false, false, false],
  ] as const)('%s için form ve rapor yetkilerini uygular', (role, write, maintenance, reports) => {
    for (const path of ['clients/edit/?id=123', 'customers/add', 'tasks/add/?project=123', 'projects/edit/']) {
      expect(canOpenAdminPath('/admin/' + path, role)).toBe(write);
    }
    expect(canOpenAdminPath('/admin/maintenance/add', role)).toBe(maintenance);
    expect(canOpenAdminPath('/admin/maintenance/view/?id=1', role)).toBe(true);
    expect(canOpenAdminPath('/admin/reports/', role)).toBe(reports);
    expect(canOpenAdminPath('/admin/permissions', role)).toBe(write && maintenance);
  });

  it('ek yetki sadece ilgili işlemi açar', () => {
    const grants = [Permission.TASK_CREATE];
    expect(canOpenAdminPath('/admin/tasks/add/', Role.TEKNISYEN, grants)).toBe(true);
    expect(canOpenAdminPath('/admin/tasks/edit/', Role.TEKNISYEN, grants)).toBe(false);
  });
});

it('kullanıcı seçeneklerinde sonraki sayfaları da sunar', async () => {
  const get = apiClient.get as jest.Mock;
  get.mockResolvedValueOnce({ data: { totalPages: 2, users: [{ name: 'Ada' }] } })
    .mockResolvedValueOnce({ data: { totalPages: 2, users: [{ name: 'Ali' }] } });
  const { users } = await getUserOptions();
  expect(users.map(user => user.name)).toEqual(['Ada', 'Ali']);
  expect(get).toHaveBeenLastCalledWith('/users', { params: { page: 2, limit: 100 } });
});
