import { ClipboardCheck, FileText, PackageCheck, Play, Plus, Truck, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Data, Dto, Schema } from '@/api/types';
import { FileList } from '@/components/domain/Files';
import { InvoiceCard } from '@/components/domain/invoice';
import { OfferForm } from '@/components/domain/OfferForm';
import { attachmentEntries, DeliveryHistory, ItemsSpec, Notes, Timeline } from '@/components/domain/order';
import { DesignFiles, DueDate, ProgressHistory } from '@/components/domain/tasks';
import { Button } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pill, Query } from '@/components/ui/Display';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { OFFER_STATUS, options, ORDER_STATUS, ORDER_TYPE, PRIORITY, STAGE, TASK_STATUS } from '@/lib/labels';
import { daysFromNow, endOfDayIso, formatDate, formatMoney, orderCode } from '@/lib/utils';

type Order = Dto<'ProsthesisOrderDetail'>;

/** Active technicians labelled with their specialization and current load. */
function useTechnicianOptions(enabled: boolean) {
  const technicians = useApi<Dto<'TechnicianProfile'>[]>('/lab/technicians', { accountStatus: 'ACTIVE' }, { enabled });
  const load = useApi<Data<'/lab/dashboard/productivity', 'get'>>('/lab/dashboard/productivity', undefined, { enabled });
  return (technicians.data ?? []).map((t) => {
    const work = load.data?.techniciansWorkload.find((w) => w.technicianId === t.technicianId);
    const open = work ? work.pendingTasksCount + work.inProgressTasksCount : 0;
    return { value: t.technicianId, label: `${t.fullName} — ${t.specialization} (${open} مهام مفتوحة)` };
  });
}

function NewTaskModal({ order, onClose }: { order: Order; onClose: () => void }) {
  const technicians = useTechnicianOptions(true);
  const [values, setValues] = useState({ title: '', description: '', technicianId: '', dueDate: daysFromNow(3), priority: 'NORMAL' });
  const set = (patch: Partial<typeof values>) => setValues({ ...values, ...patch });
  const create = useAction(
    () => api.post(`/orders/${order.orderId}/tasks`, { ...values, technicianId: Number(values.technicianId), dueDate: endOfDayIso(values.dueDate) }),
    { success: 'أُنشئت المهمة وأُشعر الفني', onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title="مهمة إنتاج جديدة">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <Input required label="عنوان المهمة" minLength={2} value={values.title} onChange={(e) => set({ title: e.target.value })} />
        <Textarea label="الوصف" value={values.description} onChange={(e) => set({ description: e.target.value })} />
        <Select required label="الفني" placeholder="اختر الفني" value={values.technicianId} onChange={(e) => set({ technicianId: e.target.value })} options={technicians} />
        <div className="grid grid-cols-2 gap-3">
          <Input required type="date" label="تاريخ الاستحقاق" min={daysFromNow(0)} value={values.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
          <Select label="الأولوية" options={options(PRIORITY)} value={values.priority} onChange={(e) => set({ priority: e.target.value })} />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>تراجع</Button>
          <Button type="submit" loading={create.isPending} disabled={values.title.trim().length < 2 || !values.technicianId || !values.dueDate}>إنشاء</Button>
        </div>
      </form>
    </Modal>
  );
}

function ReassignModal({ task, onClose }: { task: Dto<'Task'>; onClose: () => void }) {
  const technicians = useTechnicianOptions(true).filter((t) => t.value !== task.currentTechnicianId);
  const [technicianId, setTechnician] = useState('');
  const [notes, setNotes] = useState('');
  const reassign = useAction(
    () => api.patch(`/tasks/${task.taskId}/reassign`, { technicianId: Number(technicianId), notes: notes.trim() || undefined }),
    { success: 'أعيد إسناد المهمة', onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={`إعادة إسناد: ${task.title}`} footer={<Button disabled={!technicianId} loading={reassign.isPending} onClick={() => reassign.mutate()}>إسناد</Button>}>
      <div className="space-y-3">
        <Select label="الفني الجديد" placeholder="اختر الفني" value={technicianId} onChange={(e) => setTechnician(e.target.value)} options={technicians} />
        <Textarea label="ملاحظة (اختياري)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Modal>
  );
}

function Tasks({ order }: { order: Order }) {
  const tasks = useApi<Dto<'Task'>[]>(`/orders/${order.orderId}/tasks`, undefined, { refetchInterval: 20_000 });
  const [creating, setCreating] = useState(false);
  const [reassigning, setReassigning] = useState<Dto<'Task'> | null>(null);
  const executable = ['AGREED', 'IN_PROGRESS', 'REWORK_REQUIRED'].includes(order.orderStatus);
  return (
    <Card title="مهام الإنتاج" actions={executable && <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>مهمة جديدة</Button>}>
      <Query query={tasks}>
        {(list) => !list.length ? <Empty title="لم توزع أي مهمة بعد" /> : (
          <div className="space-y-3">
            {list.map((t) => (
              <details key={t.taskId} className="rounded-xl border border-line">
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 p-3">
                  <span className="font-medium">{t.title}</span>
                  <span className="text-ink-muted">{t.currentTechnicianName}</span>
                  <span className="text-xs">{STAGE[t.currentProductionStage]}</span>
                  <span className="ms-auto flex items-center gap-2"><Pill entry={PRIORITY[t.priority]} dot={false} /><Pill entry={TASK_STATUS[t.taskStatus]} /></span>
                </summary>
                <div className="space-y-3 border-t border-line p-3">
                  {t.description && <p>{t.description}</p>}
                  <Info columns={3} items={[['الاستحقاق', <DueDate task={t} />], ['بدأت', formatDate(t.startedAt)], ['اكتملت', formatDate(t.completedAt)]]} />
                  <p className="text-xs font-medium">سجل المراحل</p>
                  <ProgressHistory task={t} />
                  <p className="text-xs font-medium">ملفات التصميم</p>
                  <DesignFiles files={t.designFiles} />
                  {t.assignmentHistory.length > 1 && (
                    <p className="text-xs text-ink-muted">سجل الإسناد: {t.assignmentHistory.map((a) => a.technicianName).join(' ← ')}</p>
                  )}
                  {t.taskStatus !== 'COMPLETED' && <Button size="sm" variant="secondary" onClick={() => setReassigning(t)}>إعادة إسناد</Button>}
                </div>
              </details>
            ))}
          </div>
        )}
      </Query>
      {creating && <NewTaskModal order={order} onClose={() => setCreating(false)} />}
      {reassigning && <ReassignModal task={reassigning} onClose={() => setReassigning(null)} />}
    </Card>
  );
}

function View({ order }: { order: Order }) {
  const id = order.orderId;
  const status = order.orderStatus;
  const [dialog, setDialog] = useState<'reject' | 'deliver' | null>(null);
  const close = () => setDialog(null);
  const offers = order.offers as Dto<'PriceOffer'>[];
  const reject = useAction((rejectionReason: string) => api.post(`/orders/${id}/lab-reject`, { rejectionReason }), { success: 'رُفض الطلب', onSuccess: close });
  const stage = useAction((next: Schema['OrderStatus']) => api.patch(`/orders/${id}/stage`, { status: next }), { success: 'حُدثت مرحلة الطلب' });
  const deliver = useAction((deliveryNotes: string) => api.post(`/orders/${id}/deliveries`, { deliveryNotes: deliveryNotes || undefined }), { success: 'سُجل التسليم', onSuccess: close });
  const invoice = useAction(() => api.post(`/orders/${id}/invoice`), { success: 'صدرت الفاتورة' });
  const canInvoice = !order.invoice && ['READY_FOR_DELIVERY', 'DELIVERED_AWAITING_INSPECTION', 'REWORK_REQUIRED', 'ACCEPTED_AWAITING_PAYMENT'].includes(status);
  const agreed = !['PENDING_LAB_OFFER', 'OFFER_SENT', 'REJECTED_BY_LAB', 'OFFER_REJECTED_CLOSED', 'CANCELLED'].includes(status);
  const stageButton = (next: Schema['OrderStatus'], label: string, Icon: typeof Play, variant: 'primary' | 'secondary' = 'primary') => (
    <Button icon={Icon} variant={variant} loading={stage.isPending && stage.variables === next} onClick={() => stage.mutate(next)}>{label}</Button>
  );

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3"><span className="code">{orderCode(id)}</span><Pill entry={ORDER_STATUS[status]} /></span>}
        subtitle={`${order.dentistName} — ${order.clinicName}`}
        crumbs={[{ label: 'المخبر', to: '/lab' }, { label: 'الطلبات', to: '/lab/orders' }, { label: <span className="code">{orderCode(id)}</span> }]}
        actions={
          <>
            {(status === 'AGREED' || status === 'REWORK_REQUIRED') && stageButton('IN_PROGRESS', 'بدء الإنتاج', Play)}
            {status === 'IN_PROGRESS' && stageButton('QUALITY_CHECK', 'نقل لتدقيق الجودة', ClipboardCheck)}
            {status === 'QUALITY_CHECK' && stageButton('IN_PROGRESS', 'إعادة للإنتاج', Undo2, 'secondary')}
            {status === 'QUALITY_CHECK' && stageButton('READY_FOR_DELIVERY', 'جاهز للتسليم', PackageCheck)}
            {status === 'READY_FOR_DELIVERY' && <Button icon={Truck} onClick={() => setDialog('deliver')}>تسجيل التسليم</Button>}
            {canInvoice && <Button variant="teal" icon={FileText} loading={invoice.isPending} onClick={() => invoice.mutate()}>إصدار الفاتورة</Button>}
          </>
        }
      />
      {status === 'REWORK_REQUIRED' && <p role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft p-3 text-danger-ink">أعاد الطبيب التعويض. راجع سجل الفحص أدناه ثم أنشئ مهمة تعديل.</p>}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          {status === 'PENDING_LAB_OFFER' && (
            <Card title="الرد على الطلب المباشر" className="border-primary" actions={<Button size="sm" variant="danger-outline" icon={X} onClick={() => setDialog('reject')}>رفض الطلب</Button>}>
              <OfferForm path={`/orders/${id}/offers`} suggestedDate={order.requestedDeliveryDate} />
            </Card>
          )}
          {offers.length > 0 && !agreed && (
            <Card title="عرض مخبرك">
              {offers.map((o) => (
                <div key={o.offerId} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="code font-semibold">{formatMoney(o.proposedPrice, o.currency)}</span>
                  <span>{formatDate(o.estimatedDeliveryDate)}</span>
                  <Pill entry={OFFER_STATUS[o.offerStatus]} />
                </div>
              ))}
            </Card>
          )}
          {order.invoice && <InvoiceCard invoice={order.invoice as Dto<'Invoice'>} base="/lab/invoices" />}
          {agreed && <Tasks order={order} />}
          <Card title="المواصفات"><ItemsSpec items={order.items} instructions={order.generalInstructions} /></Card>
          <Card title="ملفات الطبيب"><FileList files={attachmentEntries(order.attachments)} /></Card>
          <DeliveryHistory deliveries={order.deliveries} inspections={order.inspections} />
          <Card title="الملاحظات"><Notes orderId={id} notes={order.notes} canAdd /></Card>
        </div>
        <div className="space-y-4">
          <Card title="ملخص الطلب">
            <Info columns={1} items={[
              ['رمز الحالة', <span className="code">{order.patientCode}</span>],
              ['نوع الطلب', ORDER_TYPE[order.orderType]],
              ['الموعد المطلوب', formatDate(order.requestedDeliveryDate)],
              ['الموعد المتفق عليه', formatDate(order.agreedDeliveryDate)],
              ['السعر المتفق عليه', <span className="code">{formatMoney(order.agreedPrice)}</span>],
            ]} />
          </Card>
          <Card title="مراحل الطلب"><Timeline entries={order.timeline} /></Card>
        </div>
      </div>
      <ReasonModal open={dialog === 'reject'} onClose={close} title="رفض الطلب" label="سبب الرفض (يظهر للطبيب)" confirmLabel="تأكيد الرفض" minLength={5} danger loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} />
      <ReasonModal open={dialog === 'deliver'} onClose={close} title="تسجيل تسليم التعويض" label="ملاحظات التسليم (اختياري)" confirmLabel="تأكيد التسليم" loading={deliver.isPending} onConfirm={(r) => deliver.mutate(r)} />
    </>
  );
}

export default function LabOrderDetail() {
  const { id } = useParams();
  const order = useApi<Order>(`/orders/${id}`, undefined, { refetchInterval: 30_000 });
  return <Query query={order}>{(data) => <View key={data.orderId} order={data} />}</Query>;
}
