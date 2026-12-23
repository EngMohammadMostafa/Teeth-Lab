import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/api/client';
import type { Dto, Schema } from '@/api/types';
import { OrdersTable } from '@/components/domain/order';
import { Card, ErrorState, Loading, PageHeader, Pagination, Tabs } from '@/components/ui/Display';
import { SearchInput } from '@/components/ui/Field';

type Status = Schema['OrderStatus'];

const TABS: { value: string; label: string; statuses: Status[] }[] = [
  { value: 'incoming', label: 'الواردة', statuses: ['PENDING_LAB_OFFER'] },
  { value: 'offered', label: 'بانتظار الطبيب', statuses: ['OFFER_SENT'] },
  { value: 'approved', label: 'المعتمدة', statuses: ['AGREED'] },
  { value: 'production', label: 'الإنتاج والتدقيق', statuses: ['IN_PROGRESS', 'QUALITY_CHECK'] },
  { value: 'rework', label: 'إعادة العمل', statuses: ['REWORK_REQUIRED'] },
  { value: 'done', label: 'الجاهزة والمسلمة والمكتملة', statuses: ['READY_FOR_DELIVERY', 'DELIVERED_AWAITING_INSPECTION', 'ACCEPTED_AWAITING_PAYMENT', 'COMPLETED'] },
];
const SIZE = 20;

export default function LabOrders() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const tab = TABS.find((t) => t.value === params.get('tab')) ?? TABS[0]!;

  // The contract filters by one status at a time; a tab may combine several.
  const statuses = TABS.flatMap((t) => t.statuses);
  const results = useQueries({
    queries: statuses.map((status) => ({
      queryKey: ['/orders', { status, search }, 'page'],
      queryFn: () => api.page<Dto<'ProsthesisOrderSummary'>>('/orders', { status, search, limit: 100 }),
    })),
  });
  const countOf = (list: Status[]) => list.reduce((n, s) => n + (results[statuses.indexOf(s)]?.data?.meta.total ?? 0), 0);
  const current = tab.statuses.map((s) => results[statuses.indexOf(s)]!);
  const rows = current.flatMap((r) => r.data?.data ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const error = current.find((r) => r.error)?.error;

  return (
    <>
      <PageHeader title="طلبات المخبر" />
      <Card flush>
        <div className="px-3">
          <Tabs value={tab.value} onChange={(v) => { setParams({ tab: v }, { replace: true }); setPage(1); }} items={TABS.map((t) => ({ value: t.value, label: t.label, count: countOf(t.statuses) }))} />
        </div>
        <div className="flex border-b border-line p-3"><SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="رقم الطلب أو الطبيب أو رمز الحالة" /></div>
        {error ? <ErrorState error={error} /> : current.some((r) => !r.data) ? <Loading /> : (
          <>
            <OrdersTable rows={rows.slice((page - 1) * SIZE, page * SIZE)} base="/lab/orders" party="dentist" />
            <Pagination meta={{ page, limit: SIZE, total: rows.length, totalPages: Math.ceil(rows.length / SIZE) }} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
