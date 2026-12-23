'use client';
import { usePermission } from '@/hooks/usePermission';

import { Suspense } from 'react';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { getAllProjects } from '@/services/projectService';
import { getAuditLogs } from '@/services/auditLogService';
import { actionLabels, resourceLabels } from '@/config/auditLabels';
import { hasPermission, Permission } from '@/config/permissionCore';
import { getStoredUserPermissions, getStoredUserRole } from '@/utils/authStorage';
import logger from '@/utils/logger';

const ChangePasswordModal = dynamic(() => import('@/components/admin/ChangePasswordModal'), {
  ssr: false,
});

let userServiceModulePromise: Promise<typeof import('@/services/userService')> | null = null;

const loadUserService = async () => {
  userServiceModulePromise ??= import('@/services/userService');
  return userServiceModulePromise;
};

// Kullanıcı türü tanımlama
interface User {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Firma Sahibi' | 'Proje Yöneticisi' | 'Depo Sorumlusu' | 'Teknisyen';
  department?: string;
  status: 'Aktif' | 'Pasif';
  avatar?: string;
  phone?: string;
  updatedAt?: string;
  joinDate?: string;
  bio?: string;
  skills?: string[];
  address?: string;
  emergencyContact?: string;
}

// Örnek rol renkleri
const roleColors = {
  'Admin': 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-400',
  'Firma Sahibi': 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-400',
  'Proje Yöneticisi': 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-400',
  'Depo Sorumlusu': 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-400',
  'Teknisyen': 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-400'
};

// Tarih formatlama fonksiyonu
const formatDate = (dateString?: string) => {
  if (!dateString) return 'Belirtilmemiş';
  
  const options: Intl.DateTimeFormatOptions = { 
    day: 'numeric', 
    month: 'long', 
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  };
  return new Date(dateString).toLocaleDateString('tr-TR', options);
};

function UserProjects({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const projects = useQuery({
    queryKey: ['projects', 'teamMember', userId, page],
    queryFn: () => getAllProjects({ teamMember: userId, page, limit: 12, dateScope: 'all' }),
  });
  if (projects.isPending) return <p>Projeler yükleniyor…</p>;
  if (projects.isError) return <button onClick={() => projects.refetch()}>Projeler yüklenemedi. Tekrar dene</button>;
  return (
    <>
      {projects.data.total === 0 && <p>Bu kullanıcı henüz hiçbir projeye atanmamış.</p>}
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {projects.data.projects.map(project => (
          <li key={project._id || project.id} className="rounded-lg border p-4">
            <Link className="font-medium text-blue-600 dark:text-blue-300 hover:underline"
              href={`/admin/projects/view?id=${project._id || project.id}`}>{project.name}</Link>
            <p className="text-sm">{formatDate(project.startDate)}</p>
          </li>
        ))}
      </ul>
      {projects.data.totalPages > 1 && <div className="mt-4 flex gap-4">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</button>
        <span>{page} / {projects.data.totalPages}</span>
        <button disabled={page >= projects.data.totalPages} onClick={() => setPage(page + 1)}>Sonraki</button>
      </div>}
    </>
  );
}

function UserActivity({ userId }: { userId: string }) {
  const logs = useQuery({
    queryKey: ['auditLogs', 'user', userId],
    queryFn: () => getAuditLogs({ user: userId, limit: 20 }),
  });
  if (logs.isPending) return <p>Aktiviteler yükleniyor…</p>;
  if (logs.isError) return <button onClick={() => logs.refetch()}>Aktiviteler yüklenemedi. Tekrar dene</button>;
  if (!logs.data.logs.length) return <p>Bu kullanıcı için kayıtlı aktivite yok.</p>;
  return <ul className="divide-y dark:divide-gray-700">
    {logs.data.logs.map(log => <li key={log._id} className="py-3">
      <p>{actionLabels[log.action] || log.action} · {resourceLabels[log.resource] || log.resource}</p>
      <time dateTime={log.createdAt} className="text-sm">{formatDate(log.createdAt)}</time>
    </li>)}
  </ul>;
}

// Kullanıcı görüntüleme bileşeni
function ViewUserContent() {
  const canEdit = usePermission(Permission.USER_UPDATE);
  const searchParams = useSearchParams();
  const userId = (searchParams.get('id') as string);
  
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<'profile' | 'projects' | 'activity'>('profile');
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  
  const canViewProjects = hasPermission(getStoredUserRole(), Permission.PROJECT_VIEW, getStoredUserPermissions());
  const canViewLogs = hasPermission(getStoredUserRole(), Permission.VIEW_AUDIT_LOGS, getStoredUserPermissions());

  // Kullanıcı verilerini yükleme
  useEffect(() => {
    const fetchUser = async () => {
      setLoading(true);
      setUser(null);
      setActiveSection('profile');
      try {
        const { getUserById, mapBackendRoleToFrontend } = await loadUserService();
        const userData = await getUserById(userId);
        
        // Backend formatını frontend formatına dönüştür
        const formattedUser = {
          id: userData._id || userData.id || '',
          name: userData.name,
          email: userData.email,
          role: mapBackendRoleToFrontend(userData.role) as 'Admin' | 'Firma Sahibi' | 'Proje Yöneticisi' | 'Depo Sorumlusu' | 'Teknisyen',
          department: userData.department,
          status: (userData.isActive ? 'Aktif' : 'Pasif') as 'Aktif' | 'Pasif',
          avatar: userData.name?.substring(0, 2).toUpperCase() || '',
          phone: userData.phone,
          address: [userData.address, userData.district, userData.city].filter(Boolean).join(', '),
          bio: userData.bio,
          skills: userData.skills,
          emergencyContact: userData.emergencyContact,
          updatedAt: userData.updatedAt,
          joinDate: userData.createdAt
        };
        
        setUser(formattedUser);
        setLoading(false);
        
      } catch (error) {
        logger.error('Veri yükleme hatası:', error);
        setLoading(false);
      }
    };
    
    fetchUser();
  }, [userId]);

  return (
    <div className="space-y-6">
      {loading ? (
        <div className="flex justify-center items-center min-h-[300px]">
          <svg className="animate-spin h-10 w-10 text-[#0066CC] dark:text-primary-light" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        </div>
      ) : !user ? (
        <div className="text-center py-12">
          <svg className="mx-auto h-12 w-12 text-gray-400 dark:text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
          </svg>
          <h2 className="mt-2 text-lg font-medium text-gray-900 dark:text-white">Kullanıcı Bulunamadı</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Bu ID&apos;ye sahip bir kullanıcı bulunamadı.</p>
          <div className="mt-6">
            <Link href="/admin/users">
              <button className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-[#0066CC] dark:bg-primary-light hover:bg-[#0055AA] dark:hover:bg-primary focus:outline-none">
                Kullanıcı Listesine Dön
              </button>
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Başlık ve Eylemler */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 bg-[#0066CC]/10 dark:bg-primary-light/10 rounded-full flex items-center justify-center">
                <span className="text-[#0066CC] dark:text-primary-light text-2xl font-medium">
                  {user.avatar || user.name.split(' ').map(n => n[0]).join('')}
                </span>
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-800 dark:text-white">{user.name}</h1>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-medium rounded-full ${roleColors[user.role]}`}>
                    {user.role}
                  </span>
                  <span className="text-gray-600 dark:text-gray-300 text-sm">{user.department}</span>
                  <span className={`ml-2 px-2.5 py-0.5 inline-flex text-xs leading-5 font-medium rounded-full ${
                    user.status === 'Aktif'
                      ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400'
                      : 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-400'
                  }`}>
                    {user.status}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/users">
                <button className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-md text-sm hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                  Kullanıcı Listesine Dön
                </button>
              </Link>
              {canEdit && <button
                onClick={() => setShowPasswordModal(true)}
                className="px-3 py-1.5 bg-yellow-600 dark:bg-yellow-700 text-white rounded-md text-sm hover:bg-yellow-700 dark:hover:bg-yellow-800 transition-colors"
              >
                Şifre Değiştir
              </button>}
              {canEdit && <Link href={`/admin/users/edit?id=${user.id}`}>
                <button className="px-3 py-1.5 bg-[#0066CC] dark:bg-primary-light text-white rounded-md text-sm hover:bg-[#0055AA] dark:hover:bg-primary transition-colors">
                  Düzenle
                </button>
              </Link>}
            </div>
          </div>

          {/* Sekme Gezinme */}
          <div className="border-b border-gray-200 dark:border-gray-700">
            <nav className="-mb-px flex space-x-6" aria-label="Tabs">
              <button
                onClick={() => setActiveSection('profile')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeSection === 'profile'
                    ? 'border-[#0066CC] dark:border-primary-light text-[#0066CC] dark:text-primary-light'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                Profil
              </button>
              {canViewProjects && <button
                onClick={() => setActiveSection('projects')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeSection === 'projects'
                    ? 'border-[#0066CC] dark:border-primary-light text-[#0066CC] dark:text-primary-light'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                Projeler
              </button>}
              {canViewLogs && <button
                onClick={() => setActiveSection('activity')}
                className={`py-4 px-1 border-b-2 font-medium text-sm ${
                  activeSection === 'activity'
                    ? 'border-[#0066CC] dark:border-primary-light text-[#0066CC] dark:text-primary-light'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                }`}
              >
                Aktivite
              </button>}
            </nav>
          </div>

          {/* Sekme İçerikleri */}
          <div className="mt-6">
            {activeSection === 'profile' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Sol Kolon - Temel Bilgiler */}
                <div className="md:col-span-2 space-y-6">
                  <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
                    <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Temel Bilgiler</h2>
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Ad Soyad</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{user.name}</p>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">E-posta</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{user.email}</p>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Şifre</h3>
                          <div className="mt-1 flex items-center gap-2">
                            <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                              Şifreler güvenlik nedeniyle hash&apos;lenmiş olarak saklanır
                            </p>
                            {canEdit && <button
                              onClick={() => setShowPasswordModal(true)}
                              className="text-sm text-[#0066CC] dark:text-primary-light hover:underline"
                            >
                              Şifreyi Değiştir
                            </button>}
                          </div>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Telefon</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{user.phone || 'Belirtilmemiş'}</p>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Adres</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{user.address || 'Belirtilmemiş'}</p>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Katılma Tarihi</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{formatDate(user.joinDate)}</p>
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Son Profil Güncellemesi</h3>
                          <p className="mt-1 text-sm text-gray-900 dark:text-white">{formatDate(user.updatedAt)}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  {user.bio && (
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
                      <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Hakkında</h2>
                      <p className="text-sm text-gray-600 dark:text-gray-300 whitespace-pre-line">{user.bio}</p>
                    </div>
                  )}
                  
                  {user.emergencyContact && (
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
                      <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Acil Durum İletişim</h2>
                      <p className="text-sm text-gray-600 dark:text-gray-300">{user.emergencyContact}</p>
                    </div>
                  )}
                </div>
                
                {/* Sağ Kolon - Rol ve Yetenekler */}
                <div className="space-y-6">
                  <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
                    <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Rol Bilgileri</h2>
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Rol</h3>
                        <div className="mt-1">
                          <span className={`px-2.5 py-1 inline-flex text-xs leading-5 font-medium rounded-full ${roleColors[user.role]}`}>
                            {user.role}
                          </span>
                        </div>
                      </div>
                      <div>
                        <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Departman</h3>
                        <p className="mt-1 text-sm text-gray-900 dark:text-white">{user.department || 'Belirtilmemiş'}</p>
                      </div>
                      <div>
                        <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Durum</h3>
                        <div className="mt-1">
                          <span className={`px-2.5 py-1 inline-flex text-xs leading-5 font-medium rounded-full ${
                            user.status === 'Aktif'
                              ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-400'
                              : 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-400'
                          }`}>
                            {user.status}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  {user.skills && user.skills.length > 0 && (
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-6">
                      <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Yetenekler</h2>
                      <div className="flex flex-wrap gap-2">
                        {user.skills.map((skill, index) => (
                          <span 
                            key={index}
                            className="px-3 py-1 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 text-xs rounded-full"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            
            {canViewProjects && activeSection === 'projects' && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm overflow-hidden">
                <div className="p-6">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Katıldığı Projeler</h2>
                  <UserProjects key={user.id} userId={user.id} />
                </div>
              </div>
            )}
            
            {canViewLogs && activeSection === 'activity' && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm overflow-hidden">
                <div className="p-6">
                  <h2 className="text-lg font-medium text-gray-900 dark:text-white mb-4">Son Aktiviteler</h2>
                  
                  <UserActivity key={user.id} userId={user.id} />
                </div>
              </div>
            )}
          </div>
        </>
      )}
      
      {/* Şifre Değiştirme Modal */}
      {user && (
        <ChangePasswordModal
          isOpen={showPasswordModal}
          onClose={() => setShowPasswordModal(false)}
          userId={user.id}
          userName={user.name}
          onSuccess={() => {
            // Şifre değiştirildikten sonra yapılacak işlemler
          }}
        />
      )}
    </div>
  );
} 
export default function ViewUser() {
  return (
    <Suspense fallback={
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0066CC] dark:border-primary"></div>
      </div>
    }>
      <ViewUserContent />
    </Suspense>
  );
}
