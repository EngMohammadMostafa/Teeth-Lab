import { CheckCircle2, Cog, Inbox, RotateCcw } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { BarsChart } from '@/components/charts/Charts';
import { OrdersTable } from '@/components/domain/order';
import { Card, Empty, Kpi, PageHeader, Pill, Query, Table } from '@/components/ui/Display';
import { ACCOUNT_STATUS } from '@/lib/labels';

export default function LabDashboard() {
  const navigate = useNavigate();
  const query = useApi<Data<'/lab/dashboard/productivity', 'get'>>('/lab/dashboard/productivity', undefined, { refetchInterval: 60_000 });
  return (
    <>
      <PageHeader title="لوحة إنتاجية المخبر" />
      <Query query={query}>
        {(d) => (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label="طلبات واردة" value={d.incomingOrdersCount} icon={Inbox} tone="amber" to="/lab/orders?tab=incoming" />
              <Kpi label="قيد التنفيذ" value={d.inProgressOrdersCount} icon={Cog} to="/lab/orders?tab=production" />
              <Kpi label="مكتملة" value={d.completedOrdersCount} icon={CheckCircle2} tone="green" to="/lab/orders?tab=done" />
              <Kpi label="إعادة عمل" value={d.reworkOrdersCount} icon={RotateCcw} tone="red" to="/lab/orders?tab=rework" />
            </div>
            <Card title="طلبات قريبة الاستحقاق أو متأخرة" flush>
              <OrdersTable rows={d.nearDueOrOverdueOrders as Dto<'ProsthesisOrderSummary'>[]} base="/lab/orders" party="dentist" empty={<Empty title="لا توجد طلبات مستعجلة" />} />
            </Card>
            <div className="grid items-start gap-4 xl:grid-cols-2">
              <BarsChart
                title="توزيع العمل على الفنيين"
                rows={d.techniciansWorkload.map((t) => ({ name: t.fullName, id: t.technicianId, pending: t.pendingTasksCount, progress: t.inProgressTasksCount, done: t.completedTasksCount }))}
                series={[
                  { key: 'pending', label: 'بانتظار البدء', color: '#D97706' },
                  { key: 'progress', label: 'قيد التنفيذ', color: '#2563EB' },
                  { key: 'done', label: 'مكتملة', color: '#0F766E' },
                ]}
                onSelect={(row) => navigate(`/lab/technicians/${row.id}`)}
              />
              <Card title="الفنيون" flush>
                <Table
                  rows={d.techniciansWorkload}
                  rowKey={(t) => t.technicianId}
                  empty={<Empty title="لم تضف فنيين بعد" />}
                  columns={[
                    { header: 'الفني', cell: (t) => <Link className="font-medium text-primary hover:underline" to={`/lab/technicians/${t.technicianId}`}>{t.fullName}</Link> },
                    { header: 'الاختصاص', cell: (t) => t.specialization },
                    { header: 'مفتوحة', cell: (t) => <span className="code">{t.pendingTasksCount + t.inProgressTasksCount}</span> },
                    { header: 'مكتملة', cell: (t) => <span className="code">{t.completedTasksCount}</span> },
                    { header: 'الحالة', cell: (t) => <Pill entry={ACCOUNT_STATUS[t.accountStatus]} /> },
                  ]}
                />
              </Card>
            </div>
          </div>
        )}
      </Query>
    </>
  );
}
