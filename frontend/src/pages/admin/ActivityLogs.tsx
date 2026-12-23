import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Card, PageHeader, Pagination, Query, Table } from '@/components/ui/Display';
import { Select } from '@/components/ui/Field';
import { ADMIN_ACTION, options } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';

export default function ActivityLogs() {
  const [action, setAction] = useState('');
  const [user, setUser] = useState<{ id: number; label: string } | null>(null);
  const [page, setPage] = useState(1);
  const list = usePage<Dto<'AdminActivityLog'>>('/admin/activity-logs', { page, action, targetUserId: user?.id });
  const users = usePage<Dto<'UserSummary'>>('/admin/users', { limit: 100 });
  return (
    <>
      <PageHeader title="سجل العمليات الإدارية" subtitle="سجل دائم لا يُحذف" />
      <Card flush>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="w-56"><Select aria-label="نوع العملية" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="كل العمليات" options={options(ADMIN_ACTION)} /></div>
          <div className="w-64">
            <Select
              aria-label="المستخدم" placeholder="كل المستخدمين" value={user?.id ?? ''}
              onChange={(e) => { setUser(e.target.value ? { id: Number(e.target.value), label: '' } : null); setPage(1); }}
              options={(users.data?.data ?? []).map((u) => ({ value: u.userId, label: u.fullName }))}
            />
          </div>
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <Table
                rows={data}
                rowKey={(l) => l.logId}
                columns={[
                  { header: 'العملية', cell: (l) => <span className="font-medium">{ADMIN_ACTION[l.action] ?? l.action}</span> },
                  { header: 'المنفذ', cell: (l) => l.adminName },
                  { header: 'الهدف', cell: (l) => (l.targetEntityType === 'USER' ? <Link className="text-primary hover:underline" to={`/admin/users/${l.targetEntityId}`}>مستخدم <span className="code">#{l.targetEntityId}</span></Link> : <>{l.targetEntityType === 'PROSTHESIS_TYPE' ? 'نوع تعويض' : 'طلب اعتماد'} <span className="code">#{l.targetEntityId}</span></>) },
                  { header: 'السبب', cell: (l) => l.reason ?? '—' },
                  { header: 'التاريخ', cell: (l) => formatDateTime(l.createdAt) },
                ]}
              />
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}
