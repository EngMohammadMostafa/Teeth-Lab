import { CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { useAuth, type Role } from '@/auth/AuthContext';
import { notificationPath } from '@/components/layout/notificationPath';
import { Button } from '@/components/ui/Button';
import { Card, Empty, PageHeader, Pagination, Query, Tabs } from '@/components/ui/Display';
import { cn, formatDateTime } from '@/lib/utils';

export default function Notifications() {
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const role = useAuth().me!.user.role as Role;
  const list = usePage<Dto<'Notification'>>('/notifications', { page, isRead: tab === 'unread' ? false : undefined });
  const readAll = useAction(() => api.patch('/notifications/read-all'), { success: 'تم تحديد الكل كمقروء' });
  const open = useAction(
    (n: Dto<'Notification'>) => (n.isRead ? Promise.resolve() : api.patch(`/notifications/${n.notificationId}/read`)),
    { onSuccess: (_r, n) => navigate(notificationPath(role, n)) },
  );
  return (
    <>
      <PageHeader title="الإشعارات" actions={<Button variant="secondary" icon={CheckCheck} loading={readAll.isPending} onClick={() => readAll.mutate()}>تحديد الكل كمقروء</Button>} />
      <Card flush>
        <div className="px-4">
          <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} items={[{ value: 'all', label: 'الكل' }, { value: 'unread', label: 'غير المقروءة', count: list.data?.unreadCount }]} />
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              {!data.length && <Empty title="لا توجد إشعارات" />}
              <ul>
                {data.map((n) => (
                  <li key={n.notificationId}>
                    <button type="button" onClick={() => open.mutate(n)} className={cn('flex w-full items-start gap-3 border-b border-line px-4 py-3 text-start hover:bg-canvas', !n.isRead && 'bg-primary-soft/50')}>
                      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.isRead ? 'bg-slate-300' : 'bg-primary')} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{n.title}</span>
                        <span className="block text-ink-muted">{n.message}</span>
                      </span>
                      <span className="shrink-0 text-xs text-ink-muted">{formatDateTime(n.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}
