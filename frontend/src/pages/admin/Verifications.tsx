import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Card, PageHeader, Pagination, Pill, Query, Table } from '@/components/ui/Display';
import { SearchInput, Select } from '@/components/ui/Field';
import { options, ROLE, VERIFICATION_STATUS } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';

export default function Verifications() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? 'PENDING');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const list = usePage<Dto<'VerificationRequest'>>('/admin/verifications', { page, search, status, role });
  const set = (setter: (v: string) => void) => (v: string) => { setter(v); setPage(1); };
  return (
    <>
      <PageHeader title="طلبات الاعتماد" subtitle="مراجعة وثائق الأطباء ومديري المخابر" />
      <Card flush>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <SearchInput value={search} onChange={set(setSearch)} placeholder="بحث بالاسم أو البريد" />
          <div className="w-44"><Select aria-label="الحالة" value={status} onChange={(e) => set(setStatus)(e.target.value)} placeholder="كل الحالات" options={options(VERIFICATION_STATUS).filter((o) => o.value !== 'NOT_REQUIRED')} /></div>
          <div className="w-44"><Select aria-label="الدور" value={role} onChange={(e) => set(setRole)(e.target.value)} placeholder="كل الأدوار" options={options(ROLE).filter((o) => o.value === 'DENTIST' || o.value === 'LAB_MANAGER')} /></div>
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <Table
                rows={data}
                rowKey={(v) => v.verificationRequestId}
                columns={[
                  { header: 'مقدم الطلب', cell: (v) => <><p className="font-medium">{v.applicantName}</p><p dir="ltr" className="text-end text-xs text-ink-muted">{v.applicantEmail}</p></> },
                  { header: 'الدور', cell: (v) => ROLE[v.applicantRole] },
                  { header: 'تاريخ التقديم', cell: (v) => formatDateTime(v.submittedAt) },
                  { header: 'الوثائق', cell: (v) => <span className="code">{v.documents.length}</span> },
                  { header: 'الحالة', cell: (v) => <Pill entry={VERIFICATION_STATUS[v.verificationStatus]} /> },
                  { header: '', cell: (v) => <Link className="font-medium text-primary hover:underline" to={`/admin/verifications/${v.verificationRequestId}`}>مراجعة</Link> },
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
