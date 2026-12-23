import { AlertTriangle, CheckCircle2, ClipboardList, Cog, FilePlus2, Tag } from 'lucide-react';
import { useApi } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { OrdersTable } from '@/components/domain/order';
import { ButtonLink } from '@/components/ui/Button';
import { Card, Empty, Kpi, PageHeader, Query } from '@/components/ui/Display';

export default function DentistDashboard() {
  const { me } = useAuth();
  const dashboard = useApi<Data<'/dentist/dashboard', 'get'>>('/dentist/dashboard');
  return (
    <>
      <PageHeader title={`أهلاً ${me!.user.fullName}`} subtitle="متابعة طلبات التعويضات" actions={<ButtonLink to="/dentist/orders/new" icon={FilePlus2}>طلب جديد</ButtonLink>} />
      <Query query={dashboard}>
        {(d) => (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Kpi label="طلبات جديدة" value={d.newCasesCount} icon={ClipboardList} to="/dentist/orders" />
              <Kpi label="قيد التنفيذ" value={d.inProgressCount} icon={Cog} tone="teal" to="/dentist/orders" />
              <Kpi label="مكتملة" value={d.completedCount} icon={CheckCircle2} tone="green" to="/dentist/archive" />
              <Kpi label="متأخرة" value={d.overdueCount} icon={AlertTriangle} tone="red" to="/dentist/orders?overdue=1" />
              <Kpi label="عروض جديدة في السوق" value={d.newOffersCount} icon={Tag} tone="amber" to="/dentist/marketplace" />
            </div>
            <Card title="أحدث الطلبات" flush actions={<ButtonLink to="/dentist/orders" variant="ghost" size="sm">عرض الكل</ButtonLink>}>
              <OrdersTable
                rows={d.recentOrders as Dto<'ProsthesisOrderSummary'>[]}
                base="/dentist/orders"
                party="laboratory"
                empty={<Empty title="لم تنشئ أي طلب بعد" action={<ButtonLink to="/dentist/orders/new" icon={FilePlus2}>إنشاء أول طلب</ButtonLink>} />}
              />
            </Card>
          </div>
        )}
      </Query>
    </>
  );
}
