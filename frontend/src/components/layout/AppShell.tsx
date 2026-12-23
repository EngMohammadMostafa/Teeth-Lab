import { useQueryClient } from '@tanstack/react-query';
import {
  Archive, Bell, Building2, ClipboardList, FilePlus2, FlaskConical, LayoutDashboard, ListChecks, LogOut, Menu,
  Receipt, ScrollText, Settings, ShieldCheck, Store, Tags, UserRound, Users, Wrench, type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { useAuth, type Role } from '@/auth/AuthContext';
import { TeethLabLogo } from '@/components/brand/TeethLabLogo';
import { Empty, Loading } from '@/components/ui/Display';
import { ROLE } from '@/lib/labels';
import { cn, formatDateTime } from '@/lib/utils';
import { notificationPath } from './notificationPath';

type Item = [to: string, label: string, icon: LucideIcon];

const MENUS: Record<Role, Item[]> = {
  ADMIN: [
    ['/admin', 'لوحة التحكم', LayoutDashboard],
    ['/admin/verifications', 'طلبات الاعتماد', ShieldCheck],
    ['/admin/users', 'المستخدمون', Users],
    ['/admin/prosthesis-types', 'أنواع التعويضات', Tags],
    ['/admin/activity-logs', 'سجل العمليات', ScrollText],
  ],
  DENTIST: [
    ['/dentist', 'لوحة التحكم', LayoutDashboard],
    ['/dentist/orders/new', 'طلب جديد', FilePlus2],
    ['/dentist/orders', 'طلباتي', ClipboardList],
    ['/dentist/laboratories', 'دليل المخابر', Building2],
    ['/dentist/marketplace', 'سوق العمل', Store],
    ['/dentist/invoices', 'الفواتير', Receipt],
    ['/dentist/archive', 'الأرشيف', Archive],
    ['/dentist/settings', 'الإعدادات', Settings],
  ],
  LAB_MANAGER: [
    ['/lab', 'لوحة التحكم', LayoutDashboard],
    ['/lab/orders', 'الطلبات', ClipboardList],
    ['/lab/marketplace', 'سوق العمل', Store],
    ['/lab/technicians', 'الفنيون', Wrench],
    ['/lab/invoices', 'الفواتير', Receipt],
    ['/lab/settings', 'إعدادات المخبر', Settings],
  ],
  TECHNICIAN: [
    ['/technician', 'مهامي', ListChecks],
    ['/technician/archive', 'الأرشيف', Archive],
    ['/technician/profile', 'ملفي الشخصي', UserRound],
  ],
};

function NotificationBell({ base }: { base: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queries = useQueryClient();
  const role = useAuth().me!.user.role as Role;
  const list = usePage<Dto<'Notification'>>('/notifications', { limit: 6 });
  const unread = list.data?.unreadCount ?? 0;
  const refetch = list.refetch;

  useEffect(() => {
    const timer = setInterval(() => void refetch(), 30_000);
    return () => clearInterval(timer);
  }, [refetch]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const openItem = async (n: Dto<'Notification'>) => {
    setOpen(false);
    if (!n.isRead) await api.patch(`/notifications/${n.notificationId}/read`).catch(() => undefined);
    await queries.invalidateQueries();
    navigate(notificationPath(role, n));
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="relative rounded-xl border border-line p-2 text-ink-muted hover:text-ink" aria-label={`الإشعارات، ${unread} غير مقروء`} aria-expanded={open}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -start-1.5 -top-1.5 min-w-[18px] rounded-full bg-danger px-1 text-center font-num text-[11px] font-semibold leading-[18px] text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="card absolute end-0 z-30 mt-2 w-[min(360px,88vw)] overflow-hidden shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="font-medium">الإشعارات</span>
            <button type="button" className="text-xs text-primary" onClick={async () => { await api.patch('/notifications/read-all'); await queries.invalidateQueries(); }}>
              تحديد الكل كمقروء
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {!list.data ? <Loading /> : !list.data.data.length ? <Empty title="لا توجد إشعارات" /> : list.data.data.map((n) => (
              <button key={n.notificationId} type="button" onClick={() => void openItem(n)} className={cn('block w-full border-b border-line px-3 py-2.5 text-start hover:bg-canvas', !n.isRead && 'bg-primary-soft/60')}>
                <span className="block font-medium">{n.title}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">{n.message}</span>
                <span className="mt-1 block text-[11px] text-ink-muted">{formatDateTime(n.createdAt)}</span>
              </button>
            ))}
          </div>
          <button type="button" className="block w-full px-3 py-2 text-center text-xs font-medium text-primary hover:bg-canvas" onClick={() => { setOpen(false); navigate(`${base}/notifications`); }}>
            عرض كل الإشعارات
          </button>
        </div>
      )}
    </div>
  );
}

export function AppShell() {
  const { me, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const role = me!.user.role as Role;
  const menu = MENUS[role];
  const base = menu[0]![0];
  const place =
    role === 'DENTIST' ? me!.dentist?.clinicName : role === 'LAB_MANAGER' ? me!.laboratory?.laboratoryName
      : role === 'TECHNICIAN' ? me!.technician?.laboratoryName : 'إدارة المنصة';

  // The most specific matching entry is highlighted (so "new order" and "my orders" never both are).
  const active = menu
    .map(([to]) => to)
    .filter((to) => location.pathname === to || (to !== base && location.pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <div className="min-h-screen lg:flex">
      {open && <button type="button" aria-label="إغلاق القائمة" className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 start-0 z-40 flex w-60 flex-col border-e border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0', open ? 'translate-x-0' : 'translate-x-full')}>
        <div className="flex h-16 items-center border-b border-line px-4"><TeethLabLogo /></div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {menu.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 font-medium', active === to ? 'bg-primary-soft text-primary' : 'text-ink-muted hover:bg-canvas hover:text-ink')}>
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2 border-t border-line p-3 text-xs text-ink-muted">
          <FlaskConical className="h-4 w-4 text-teal" />
          منصة التعويضات السنية
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface px-4">
          <button type="button" className="rounded-xl border border-line p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="فتح القائمة">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{me!.user.fullName}</p>
            <p className="truncate text-xs text-ink-muted">{ROLE[role]}{place ? ` · ${place}` : ''}</p>
          </div>
          <NotificationBell base={base} />
          <button type="button" onClick={() => void signOut()} className="flex items-center gap-2 rounded-xl border border-line p-2 text-ink-muted hover:text-danger sm:px-3">
            <LogOut className="h-5 w-5" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </header>
        <main className="mx-auto max-w-7xl p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
