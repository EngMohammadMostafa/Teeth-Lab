import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Card, PageHeader, Pagination, Pill, Query, Table } from '@/components/ui/Display';
import { SearchInput, Select } from '@/components/ui/Field';
import { ACCOUNT_STATUS, options, ROLE, VERIFICATION_STATUS } from '@/lib/labels';
import { formatDate } from '@/lib/utils';

export default function Users() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState(params.get('role') ?? '');
  const [accountStatus, setAccountStatus] = useState(params.get('accountStatus') ?? '');
  const [verificationStatus, setVerification] = useState('');
  const [page, setPage] = useState(1);
  const list = usePage<Dto<'UserSummary'>>('/admin/users', { page, search, role, accountStatus, verificationStatus });
  const set = (setter: (v: string) => void) => (v: string) => { setter(v); setPage(1); };
  return (
    <>
      <PageHeader title="المستخدمون" />
      <Card flush>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <SearchInput value={search} onChange={set(setSearch)} placeholder="بحث بالاسم أو البريد أو الهاتف" />
          <div className="w-40"><Select aria-label="الدور" value={role} onChange={(e) => set(setRole)(e.target.value)} placeholder="كل الأدوار" options={options(ROLE).filter((o) => o.value !== 'ADMIN')} /></div>
          <div className="w-40"><Select aria-label="حالة الحساب" value={accountStatus} onChange={(e) => set(setAccountStatus)(e.target.value)} placeholder="كل الحسابات" options={options(ACCOUNT_STATUS)} /></div>
          <div className="w-40"><Select aria-label="حالة الاعتماد" value={verificationStatus} onChange={(e) => set(setVerification)(e.target.value)} placeholder="كل الاعتمادات" options={options(VERIFICATION_STATUS)} /></div>
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <Table
                rows={data}
                rowKey={(u) => u.userId}
                columns={[
                  { header: 'الاسم', cell: (u) => <Link className="font-medium text-primary hover:underline" to={`/admin/users/${u.userId}`}>{u.fullName}</Link> },
                  { header: 'البريد', cell: (u) => <span dir="ltr">{u.email}</span> },
                  { header: 'الهاتف', cell: (u) => <span className="code">{u.phone ?? '—'}</span> },
                  { header: 'الدور', cell: (u) => ROLE[u.role] },
                  { header: 'الحساب', cell: (u) => <Pill entry={ACCOUNT_STATUS[u.accountStatus]} /> },
                  { header: 'الاعتماد', cell: (u) => <Pill entry={VERIFICATION_STATUS[u.verificationStatus]} dot={false} /> },
                  { header: 'أُنشئ', cell: (u) => formatDate(u.createdAt) },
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
