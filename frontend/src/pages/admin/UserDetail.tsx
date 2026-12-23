import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pill, Query } from '@/components/ui/Display';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { ACCOUNT_STATUS, ADMIN_ACTION, ROLE, VERIFICATION_STATUS } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';

const LABELS: Record<string, string> = {
  specialization: 'الاختصاص', clinicName: 'العيادة', clinicLocation: 'عنوان العيادة', laboratoryName: 'المخبر',
  address: 'العنوان', contactInfo: 'معلومات التواصل',
};

export default function UserDetail() {
  const { id } = useParams();
  const [deactivating, setDeactivating] = useState(false);
  const query = useApi<Data<'/admin/users/{userId}', 'get'>>(`/admin/users/${id}`);
  const deactivate = useAction(
    (reason: string) => api.patch(`/admin/users/${id}/deactivate`, { reason }),
    { success: 'تم تعطيل الحساب', onSuccess: () => setDeactivating(false) },
  );
  const activate = useAction(() => api.patch(`/admin/users/${id}/activate`), { success: 'تم تفعيل الحساب' });
  const reactivate = useAction(() => api.patch(`/admin/users/${id}/reactivate`), { success: 'أعيد تفعيل الحساب' });

  return (
    <Query query={query}>
      {(data) => {
        const user = data.user as Dto<'UserSummary'>;
        const profile = data.profile as unknown as Record<string, unknown>;
        const logs = data.recentAdminLogs as Dto<'AdminActivityLog'>[];
        const eligible = user.verificationStatus === 'APPROVED' || user.verificationStatus === 'NOT_REQUIRED';
        const wasDeactivated = logs.find((l) => l.action.startsWith('USER_'))?.action === 'USER_DEACTIVATE';
        return (
          <>
            <PageHeader
              title={user.fullName}
              subtitle={ROLE[user.role]}
              crumbs={[{ label: 'المستخدمون', to: '/admin/users' }, { label: user.fullName }]}
              actions={
                user.accountStatus === 'ACTIVE' ? (
                  <Button variant="danger-outline" onClick={() => setDeactivating(true)}>تعطيل الحساب</Button>
                ) : eligible ? (
                  wasDeactivated
                    ? <Button loading={reactivate.isPending} onClick={() => reactivate.mutate()}>إعادة التفعيل</Button>
                    : <Button loading={activate.isPending} onClick={() => activate.mutate()}>تفعيل الحساب</Button>
                ) : null
              }
            />
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="بيانات الحساب">
                <Info items={[
                  ['البريد الإلكتروني', <span dir="ltr">{user.email}</span>],
                  ['رقم الهاتف', <span className="code">{user.phone}</span>],
                  ['حالة الحساب', <Pill entry={ACCOUNT_STATUS[user.accountStatus]} />],
                  ['الاعتماد المهني', <Pill entry={VERIFICATION_STATUS[user.verificationStatus]} />],
                  ['تاريخ الإنشاء', formatDateTime(user.createdAt)],
                  ...Object.entries(LABELS).filter(([k]) => profile[k]).map(([k, label]): [string, string] => [label, String(profile[k])]),
                ]} />
              </Card>
              <Card title="سجل الإجراءات الإدارية">
                {!logs.length ? <Empty title="لا توجد إجراءات على هذا الحساب" /> : (
                  <ul className="space-y-2">
                    {logs.map((l) => (
                      <li key={l.logId} className="rounded-xl border border-line p-3">
                        <p className="font-medium">{ADMIN_ACTION[l.action] ?? l.action}</p>
                        <p className="text-xs text-ink-muted">{l.adminName} · {formatDateTime(l.createdAt)}</p>
                        {l.reason && <p className="mt-1">{l.reason}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <ReasonModal open={deactivating} onClose={() => setDeactivating(false)} title="تعطيل الحساب" label="سبب التعطيل" confirmLabel="تعطيل" minLength={5} danger loading={deactivate.isPending} onConfirm={(r) => deactivate.mutate(r)}>
              <p className="text-ink-muted">لن يُحذف أي شيء؛ تبقى جميع الطلبات والسجلات محفوظة.</p>
            </ReasonModal>
          </>
        );
      }}
    </Query>
  );
}
