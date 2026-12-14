'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import AdminShortcut from '@/components/admin/AdminShortcut';
import PublicMaintenanceGate from '@/components/layout/PublicMaintenanceGate';

const WebVitals = dynamic(() => import('@/components/common/WebVitals').then((mod) => mod.WebVitals), { ssr: false });

interface GlobalClientShellProps {
  analyticsId?: string;
}

export default function GlobalClientShell({ analyticsId }: GlobalClientShellProps) {
  useEffect(() => {
    const isNative = 'Capacitor' in window || navigator.userAgent.includes('Electron');
    if (isNative && ['/', '/index.html', ''].includes(window.location.pathname)) {
      window.location.replace('/admin/login/');
    }
  }, []);

  return (
    <>
      <PublicMaintenanceGate />
      <AdminShortcut />
      {analyticsId ? <WebVitals analyticsId={analyticsId} /> : null}
    </>
  );
}
