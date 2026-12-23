import { useState } from 'react';
import { useApi, usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { labOptions, useLaboratories } from '@/components/domain/LabPicker';
import { OrdersTable } from '@/components/domain/order';
import { Card, PageHeader, Pagination, Query } from '@/components/ui/Display';
import { Input, Select } from '@/components/ui/Field';

export default function DentistArchive() {
  const [filters, setFilters] = useState({ patientCode: '', orderId: '', prosthesisTypeId: '', laboratoryId: '', fromDate: '', toDate: '' });
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); };
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const labs = useLaboratories();
  // People type the order number as shown (TL-1042); the API expects its id.
  const typed = Number(filters.orderId.replace(/\D/g, ''));
  const orderId = typed > 1000 ? typed - 1000 : typed || undefined;
  const list = usePage<Dto<'ProsthesisOrderSummary'>>('/dentist/archive', { page, ...filters, orderId });
  return (
    <>
      <PageHeader title="الأرشيف" subtitle="الطلبات المنتهية مع كامل سجلها" />
      <Card flush>
        <div className="flex flex-wrap items-end gap-2 border-b border-line p-3">
          <div className="w-40"><Input label="رمز المريض" dir="ltr" value={filters.patientCode} onChange={(e) => set({ patientCode: e.target.value })} /></div>
          <div className="w-36"><Input label="رقم الطلب" dir="ltr" placeholder="TL-1001" value={filters.orderId} onChange={(e) => set({ orderId: e.target.value })} /></div>
          <div className="w-48"><Select label="نوع التعويض" placeholder="الكل" value={filters.prosthesisTypeId} onChange={(e) => set({ prosthesisTypeId: e.target.value })} options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))} /></div>
          <div className="w-56"><Select label="المخبر" placeholder="الكل" value={filters.laboratoryId} onChange={(e) => set({ laboratoryId: e.target.value })} options={labOptions(labs.data?.data)} /></div>
          <Input type="date" label="من" value={filters.fromDate} onChange={(e) => set({ fromDate: e.target.value })} />
          <Input type="date" label="إلى" value={filters.toDate} onChange={(e) => set({ toDate: e.target.value })} />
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
