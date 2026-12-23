import { useQueries } from '@tanstack/react-query';
import { Activity, Building2, CheckCircle2, ClipboardList, Clock, ShieldCheck, Stethoscope, UserX, Wrench, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/api/client';
import { useApi } from '@/api/hooks';
import type { Data } from '@/api/types';
import { BarsChart, DonutChart, TrendChart } from '@/components/charts/Charts';
import { Kpi, PageHeader, Query, Tabs } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';
import { daysFromNow, toDateInput } from '@/lib/utils';

type Stats = Data<'/admin/dashboard/stats', 'get'>;
type Period = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM';

/** The window of equal length just before the selected one. */
const PREVIOUS: Partial<Record<Period, [number, number]>> = { TODAY: [-1, -1], WEEK: [-14, -8], MONTH: [-60, -31] };

const monthName = new Intl.DateTimeFormat('ar-u-ca-gregory', { month: 'long' });
const MONTHS = Array.from({ length: 6 }, (_, i) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  return { name: monthName.format(start), from: toDateInput(start), to: toDateInput(end) };
});

export default function AdminDashboard() {
  const [period, setPeriod] = useState<Period>('ALL');
  const [from, setFrom] = useState(daysFromNow(-30));
  const [to, setTo] = useState(daysFromNow(0));
  const params = period === 'CUSTOM' ? { period, from, to } : { period };
  const stats = useApi<Stats>('/admin/dashboard/stats', params, { enabled: period !== 'CUSTOM' || (!!from && !!to && from <= to) });

  const window = PREVIOUS[period];
  const before = useApi<Stats>(
    '/admin/dashboard/stats',
    window ? { period: 'CUSTOM', from: daysFromNow(window[0]), to: daysFromNow(window[1]) } : undefined,
    { enabled: Boolean(window) },
  );
  const change = (key: keyof Stats['orders']) => {
    const old = window ? before.data?.orders[key] : undefined;
    if (!old || !stats.data) return null;
    return Math.round(((stats.data.orders[key]! - old) / old) * 100);
  };

  const months = useQueries({
    queries: MONTHS.map((m) => ({
      queryKey: ['/admin/dashboard/stats', 'month', m.from],
      queryFn: () => api.get<Stats>('/admin/dashboard/stats', { period: 'CUSTOM', from: m.from, to: m.to }),
    })),
  });
  const trend = months.every((q) => q.data)
    ? months.map((q, i) => ({ name: MONTHS[i]!.name, total: q.data!.orders.totalOrders!, completed: q.data!.orders.completedOrders! }))
    : [];

  return (
    <>
      <PageHeader title="لوحة تحكم المنصة" subtitle="نظرة شاملة على المستخدمين والطلبات" />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Tabs value={period} onChange={setPeriod} items={[
          { value: 'ALL', label: 'كل الفترات' }, { value: 'TODAY', label: 'اليوم' }, { value: 'WEEK', label: 'أسبوع' },
          { value: 'MONTH', label: '30 يوماً' }, { value: 'CUSTOM', label: 'مخصص' },
        ]} />
        {period === 'CUSTOM' && (
          <div className="flex items-end gap-2">
            <Input type="date" label="من" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" label="إلى" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
      </div>
      <Query query={stats}>
        {({ users, orders }) => {
          const other = orders.totalOrders! - orders.inProgressOrders! - orders.completedOrders! - orders.cancelledOrders!;
          return (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Kpi label="أطباء الأسنان" value={users.totalDentists!} icon={Stethoscope} to="/admin/users?role=DENTIST" />
                <Kpi label="المخابر" value={users.totalLaboratories!} icon={Building2} tone="teal" to="/admin/users?role=LAB_MANAGER" />
                <Kpi label="الفنيون" value={users.totalTechnicians!} icon={Wrench} tone="gray" to="/admin/users?role=TECHNICIAN" />
                <Kpi label="حسابات مهنية معتمدة" value={users.verifiedProfessionalAccounts!} icon={ShieldCheck} tone="green" />
                <Kpi label="طلبات اعتماد معلقة" value={users.pendingVerificationRequests!} icon={Clock} tone="amber" to="/admin/verifications?status=PENDING" />
                <Kpi label="حسابات غير نشطة" value={users.inactiveAccounts!} icon={UserX} tone="red" to="/admin/users?accountStatus=INACTIVE" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Kpi label="إجمالي الطلبات" value={orders.totalOrders!} icon={ClipboardList} change={change('totalOrders')} />
                <Kpi label="قيد التنفيذ" value={orders.inProgressOrders!} icon={Activity} tone="blue" change={change('inProgressOrders')} />
                <Kpi label="مكتملة" value={orders.completedOrders!} icon={CheckCircle2} tone="green" change={change('completedOrders')} />
                <Kpi label="ملغاة" value={orders.cancelledOrders!} icon={XCircle} tone="red" change={change('cancelledOrders')} />
              </div>
              <TrendChart title="الطلبات خلال آخر 6 أشهر" rows={trend} series={[
                { key: 'total', label: 'الطلبات المنشأة', color: '#2563EB' },
                { key: 'completed', label: 'المكتملة منها', color: '#0F766E' },
              ]} />
              <div className="grid gap-4 lg:grid-cols-2">
                <DonutChart title="توزيع حالات الطلبات" parts={[
                  { name: 'قيد التنفيذ', value: orders.inProgressOrders!, color: '#2563EB' },
                  { name: 'مكتملة', value: orders.completedOrders!, color: '#0F766E' },
                  { name: 'ملغاة', value: orders.cancelledOrders!, color: '#DC2626' },
                  { name: 'أخرى (قبل الاتفاق)', value: other, color: '#94A3B8' },
                ]} />
                <BarsChart title="المستخدمون حسب الدور" series={[{ key: 'count', label: 'العدد', color: '#2563EB' }]} rows={[
                  { name: 'أطباء الأسنان', count: users.totalDentists! },
                  { name: 'المخابر', count: users.totalLaboratories! },
                  { name: 'الفنيون', count: users.totalTechnicians! },
                ]} />
              </div>
            </div>
          );
        }}
      </Query>
    </>
  );
}
