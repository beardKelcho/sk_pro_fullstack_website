'use client';
import dynamic from 'next/dynamic';
const ResetPasswordPageClient = dynamic(() => import('@/components/admin/auth/ResetPasswordPageClient'), { ssr: false });
export default function ResetPasswordPage() { return <ResetPasswordPageClient />; }
