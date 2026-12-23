import { FilePlus2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi, usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { OrdersTable } from '@/components/domain/order';
import { ButtonLink } from '@/components/ui/Button';
import { Card, PageHeader, Pagination, Query } from '@/components/ui/Display';
import { Checkbox, Input, SearchInput, Select } from '@/components/ui/Field';
import { options, ORDER_STATUS, ORDER_TYPE } from '@/lib/labels';

export default function DentistOrders() {
  const [params] = useSearchParams();
  const [filters, setFilters] = useState({
    search: '', status: '', orderType: '', patientCode: '', prosthesisTypeId: '', fromDate: '', toDate: '',
    overdueOnly: params.get('overdue') === '1',
  });
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); };
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const list = usePage<Dto<'ProsthesisOrderSummary'>>('/orders', { page, ...filters, overdueOnly: filters.overdueOnly || undefined });
  return (
    <>
      <PageHeader title="طلباتي" actions={<ButtonLink to="/dentist/orders/new" icon={FilePlus2}>طلب جديد</ButtonLink>} />
      <Card flush>
        <div className="flex flex-wrap items-end gap-2 border-b border-line p-3">
          <SearchInput value={filters.search} onChange={(search) => set({ search })} placeholder="رقم الطلب أو المخبر أو الرمز" />
          <div className="w-44"><Select aria-label="الحالة" placeholder="كل الحالات" value={filters.status} onChange={(e) => set({ status: e.target.value })} options={options(ORDER_STATUS)} /></div>
          <div className="w-36"><Select aria-label="نوع الطلب" placeholder="كل الأنواع" value={filters.orderType} onChange={(e) => set({ orderType: e.target.value })} options={options(ORDER_TYPE)} /></div>
          <div className="w-44"><Select aria-label="نوع التعويض" placeholder="كل التعويضات" value={filters.prosthesisTypeId} onChange={(e) => set({ prosthesisTypeId: e.target.value })} options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))} /></div>
          <div className="w-36"><input className="control" aria-label="رمز المريض" placeholder="رمز المريض" value={filters.patientCode} onChange={(e) => set({ patientCode: e.target.value })} /></div>
          <Input type="date" label="من" value={filters.fromDate} onChange={(e) => set({ fromDate: e.target.value })} />
          <Input type="date" label="إلى" value={filters.toDate} onChange={(e) => set({ toDate: e.target.value })} />
          <Checkbox className="h-10" label="المتأخرة فقط" checked={filters.overdueOnly} onChange={(e) => set({ overdueOnly: e.target.checked })} />
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <OrdersTable rows={data} base="/dentist/orders" party="laboratory" />
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}
