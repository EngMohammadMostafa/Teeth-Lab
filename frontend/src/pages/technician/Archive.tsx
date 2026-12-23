import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApi, usePage } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { FileList } from '@/components/domain/Files';
import { attachmentEntries, ItemsSpec, OrderCode } from '@/components/domain/order';
import { DesignFiles, ProgressHistory, TasksTable } from '@/components/domain/tasks';
import { Card, Empty, Info, PageHeader, Pagination, Query } from '@/components/ui/Display';
import { Input, Select } from '@/components/ui/Field';
import { formatDate } from '@/lib/utils';

export default function TechnicianArchive() {
  const [filters, setFilters] = useState({ orderId: '', prosthesisTypeId: '', completedFrom: '', completedTo: '' });
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); };
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const typed = Number(filters.orderId.replace(/\D/g, ''));
  const orderId = typed > 1000 ? typed - 1000 : typed || undefined;
  const list = usePage<Dto<'Task'>>('/technician/archive', { page, ...filters, orderId });
  return (
    <>
      <PageHeader title="أرشيف أعمالي" />
      <Card flush>
        <div className="flex flex-wrap items-end gap-2 border-b border-line p-3">
          <div className="w-40"><Input label="رقم الحالة" dir="ltr" placeholder="TL-1001" value={filters.orderId} onChange={(e) => set({ orderId: e.target.value })} /></div>
          <div className="w-48"><Select label="النوع" placeholder="الكل" value={filters.prosthesisTypeId} onChange={(e) => set({ prosthesisTypeId: e.target.value })} options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))} /></div>
          <Input type="date" label="أُنجزت من" value={filters.completedFrom} onChange={(e) => set({ completedFrom: e.target.value })} />
          <Input type="date" label="إلى" value={filters.completedTo} onChange={(e) => set({ completedTo: e.target.value })} />
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <TasksTable tasks={data} to={(t) => `/technician/archive/${t.taskId}`} empty={<Empty title="لا توجد أعمال مؤرشفة" />} />
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}

export function ArchiveDetail() {
  const { id } = useParams();
  const query = useApi<Data<'/technician/archive/{taskId}', 'get'>>(`/technician/archive/${id}`);
  return (
    <Query query={query}>
      {(data) => {
        const task = data.task as Dto<'Task'>;
        return (
          <>
            <PageHeader title={task.title} crumbs={[{ label: 'الأرشيف', to: '/technician/archive' }, { label: <span className="code">#{task.taskId}</span> }]} />
            <div className="space-y-4">
              <Card title="ملخص">
                <Info columns={3} items={[['الطلب', <OrderCode id={task.orderId} />], ['بدأت', formatDate(task.startedAt)], ['اكتملت', formatDate(task.completedAt)]]} />
              </Card>
              <Card title="المواصفات"><ItemsSpec items={data.orderSpecs.items as Dto<'ProsthesisItem'>[]} /></Card>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="الملفات الأصلية"><FileList files={attachmentEntries(data.orderSpecs.attachments as Dto<'OrderAttachment'>[])} /></Card>
                <Card title="ملفات التصميم"><DesignFiles files={task.designFiles} /></Card>
              </div>
              <Card title="سجل المراحل"><ProgressHistory task={task} /></Card>
            </div>
          </>
        );
      }}
    </Query>
  );
}
