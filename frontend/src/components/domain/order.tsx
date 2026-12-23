/** Building blocks shared by the dentist, laboratory and technician order screens. */
import { Check, Circle, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Card, Empty, Info, Pill, Table, type Column } from '@/components/ui/Display';
import { Textarea } from '@/components/ui/Field';
import { DELIVERY_STATUS, ORDER_STATUS, ROLE } from '@/lib/labels';
import { cn, formatDate, formatDateTime, formatMoney, orderCode } from '@/lib/utils';
import { FdiChart } from './FdiChart';
import { FileList } from './Files';

export const OrderCode = ({ id }: { id: number }) => <span className="code font-semibold">{orderCode(id)}</span>;

export const attachmentEntries = (list: Dto<'OrderAttachment'>[]) =>
  list.map((a) => ({
    key: a.attachmentId,
    name: a.fileName,
    size: a.fileSize,
    note: a.purpose === 'REWORK_EVIDENCE' ? 'دليل إعادة العمل' : a.purpose === 'ADDITIONAL_REFERENCE' ? 'مرجع إضافي' : undefined,
    previewUrl: a.previewUrl,
    downloadUrl: a.downloadUrl,
  }));

export function OrdersTable({ rows, base, party, empty }: {
  rows: Dto<'ProsthesisOrderSummary'>[]; base: string; party: 'dentist' | 'laboratory'; empty?: ReactNode;
}) {
  const columns: Column<Dto<'ProsthesisOrderSummary'>>[] = [
    { header: 'رقم الطلب', cell: (o) => <Link className="text-primary hover:underline" to={`${base}/${o.orderId}`}><OrderCode id={o.orderId} /></Link> },
    { header: 'رمز الحالة', cell: (o) => <span className="code">{o.patientCode}</span> },
    party === 'dentist'
      ? { header: 'الطبيب', cell: (o) => <><p>{o.dentistName}</p><p className="text-xs text-ink-muted">{o.clinicName}</p></> }
      : { header: 'المخبر', cell: (o) => o.laboratoryName ?? <span className="text-ink-muted">—</span> },
    { header: 'التعويض', cell: (o) => <span dir="ltr" className="line-clamp-2 min-w-[170px] max-w-[260px] text-end" title={o.prosthesisSummary}>{o.prosthesisSummary}</span> },
    { header: 'موعد التسليم', cell: (o) => <span className="whitespace-nowrap">{formatDate(o.agreedDeliveryDate ?? o.requestedDeliveryDate)}</span> },
    { header: 'السعر', cell: (o) => <span className="code">{formatMoney(o.agreedPrice)}</span> },
    { header: 'الحالة', cell: (o) => <Pill entry={ORDER_STATUS[o.orderStatus]} /> },
  ];
  return <Table rows={rows} columns={columns} rowKey={(o) => o.orderId} empty={empty ?? <Empty title="لا توجد طلبات مطابقة" />} />;
}

export function ItemsSpec({ items, instructions }: { items: Dto<'ProsthesisItem'>[]; instructions?: string | null }) {
  const teeth = items.flatMap((i) => i.fdiToothNumbers);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.itemId} className="rounded-xl border border-line p-3">
            <p className="mb-2 font-semibold">{item.prosthesisTypeName}</p>
            <Info
              columns={3}
              items={[
                ['الأسنان (FDI)', <span className="code">{item.fdiToothNumbers.join(', ')}</span>],
                ['المادة', item.material],
                ['اللون', item.color],
                ['القياسات', item.measurements],
                ['المواصفات الفنية', item.technicalSpecifications],
              ]}
            />
          </div>
        ))}
        {instructions && (
          <div className="rounded-xl bg-canvas p-3">
            <p className="text-xs text-ink-muted">تعليمات عامة</p>
            <p className="whitespace-pre-wrap">{instructions}</p>
          </div>
        )}
      </div>
      <FdiChart value={teeth} className="max-w-[280px]" />
    </div>
  );
}

export function Timeline({ entries }: { entries: Dto<'TimelineEntry'>[] }) {
  return (
    <ol>
      {entries.map((e, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
          {i < entries.length - 1 && <span className={cn('absolute bottom-0 start-[11px] top-6 w-px', e.state === 'COMPLETED' ? 'bg-teal' : 'bg-line')} />}
          <span className={cn('z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2', e.state === 'COMPLETED' ? 'border-teal bg-teal text-white' : e.state === 'CURRENT' ? 'border-primary bg-primary-soft text-primary' : 'border-line bg-surface text-slate-300')}>
            {e.state === 'COMPLETED' ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-2 w-2 fill-current" />}
          </span>
          <div className="min-w-0">
            <p className={cn('font-medium', e.state === 'PENDING' && 'text-ink-muted', e.stepKey === 'REWORK_REQUESTED' && 'text-danger-ink')}>{e.label}</p>
            {e.timestamp && <p className="text-xs text-ink-muted">{formatDateTime(e.timestamp)}{e.actorName && ` · ${e.actorName}`}</p>}
            {e.notes && <p className="mt-1 rounded-lg bg-canvas px-2 py-1 text-xs">{e.notes}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Notes({ orderId, notes, canAdd }: { orderId: number; notes: Dto<'OrderNote'>[]; canAdd?: boolean }) {
  const [content, setContent] = useState('');
  const add = useAction(() => api.post(`/orders/${orderId}/notes`, { content: content.trim() }), {
    success: 'أضيفت الملاحظة',
    onSuccess: () => setContent(''),
  });
  return (
    <div className="space-y-3">
      {!notes.length && <p className="text-xs text-ink-muted">لا توجد ملاحظات بعد</p>}
      {notes.map((n) => (
        <div key={n.noteId} className={cn('rounded-xl border p-3', n.noteType === 'REWORK_FEEDBACK' ? 'border-danger/30 bg-danger-soft' : 'border-line')}>
          <p className="text-xs text-ink-muted">{n.authorName} · {ROLE[n.authorRole]} · {formatDateTime(n.createdAt)}</p>
          <p className="mt-1 whitespace-pre-wrap">{n.content}</p>
        </div>
      ))}
      {canAdd && (
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (content.trim()) add.mutate(); }}>
          <div className="flex-1"><Textarea label="ملاحظة جديدة" rows={2} maxLength={2000} value={content} onChange={(e) => setContent(e.target.value)} /></div>
          <Button type="submit" icon={Send} loading={add.isPending} disabled={!content.trim()}>إرسال</Button>
        </form>
      )}
    </div>
  );
}

export function DeliveryHistory({ deliveries, inspections }: { deliveries: Dto<'Delivery'>[]; inspections: Dto<'ProductInspection'>[] }) {
  if (!deliveries.length) return null;
  return (
    <Card title="سجل التسليم والفحص">
      <div className="space-y-3">
        {deliveries.map((d) => {
          const inspection = inspections.find((i) => i.deliveryId === d.deliveryId);
          return (
            <div key={d.deliveryId} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">التسليم رقم <span className="code">{d.cycleNumber}</span> · {formatDateTime(d.deliveryDate)}</p>
                <Pill entry={DELIVERY_STATUS[d.deliveryStatus]} />
              </div>
              {d.deliveryNotes && <p className="mt-1 text-ink-muted">{d.deliveryNotes}</p>}
              {inspection && (
                <div className="mt-2 space-y-2 border-t border-line pt-2">
                  <p className="text-xs text-ink-muted">نتيجة الفحص · {formatDateTime(inspection.inspectionDate)}</p>
                  {inspection.inspectionNotes && <p>{inspection.inspectionNotes}</p>}
                  {inspection.evidenceAttachments.length > 0 && <FileList files={attachmentEntries(inspection.evidenceAttachments)} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
