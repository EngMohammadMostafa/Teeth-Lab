import { Ban, Check, Pencil, RotateCcw, Send, Star, Store, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi, usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { FileDrop, FileList, MEDICAL_ACCEPT } from '@/components/domain/Files';
import { SendDirectModal } from '@/components/domain/LabPicker';
import { InvoiceCard } from '@/components/domain/invoice';
import { attachmentEntries, DeliveryHistory, ItemsSpec, Notes, Timeline } from '@/components/domain/order';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, Info, PageHeader, Pill, Query, Stars } from '@/components/ui/Display';
import { Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { OFFER_STATUS, ORDER_STATUS, ORDER_TYPE } from '@/lib/labels';
import { formatDate, formatMoney, orderCode } from '@/lib/utils';

type Order = Dto<'ProsthesisOrderDetail'>;

function Inspection({ order }: { order: Order }) {
  const delivery = order.deliveries.find((d) => d.deliveryStatus === 'DELIVERED');
  const [mode, setMode] = useState<'accept' | 'reject' | null>(null);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const accept = useAction(
    () => api.post(`/orders/${order.orderId}/inspections/accept`, { deliveryId: delivery!.deliveryId, inspectionNotes: notes.trim() || undefined }),
    { success: 'تم تأكيد قبول التعويض', onSuccess: () => setMode(null) },
  );
  const reject = useAction(
    () => {
      const body = new FormData();
      body.append('deliveryId', String(delivery!.deliveryId));
      body.append('inspectionNotes', notes.trim());
      photos.forEach((p) => body.append('evidenceFiles', p));
      return api.post(`/orders/${order.orderId}/inspections/reject-rework`, body);
    },
    { success: 'أعيد التعويض للمخبر', onSuccess: () => { setMode(null); setNotes(''); setPhotos([]); } },
  );
  if (!delivery) return null;
  return (
    <Card title="فحص التعويض المستلم" className="border-teal">
      <p className="mb-3">افحص التعويض ثم أكد قبوله أو أعده للمخبر مع توضيح المشكلة. لا يُفعّل الدفع قبل القبول.</p>
      <div className="flex flex-wrap gap-2">
        <Button icon={Check} variant="teal" onClick={() => setMode('accept')}>قبول التعويض</Button>
        <Button icon={RotateCcw} variant="danger-outline" onClick={() => setMode('reject')}>رفض وإعادة للعمل</Button>
      </div>
      <Modal open={mode !== null} onClose={() => setMode(null)} title={mode === 'accept' ? 'تأكيد قبول التعويض' : 'إعادة التعويض للعمل'} footer={
        <>
          <Button variant="secondary" onClick={() => setMode(null)}>تراجع</Button>
          {mode === 'accept'
            ? <Button variant="teal" loading={accept.isPending} onClick={() => accept.mutate()}>تأكيد القبول</Button>
            : <Button variant="danger" loading={reject.isPending} disabled={notes.trim().length < 3} onClick={() => reject.mutate()}>إعادة للمخبر</Button>}
        </>
      }>
        <div className="space-y-3">
          <Textarea label={mode === 'accept' ? 'ملاحظات (اختياري)' : 'وصف المشكلة'} required={mode === 'reject'} value={notes} onChange={(e) => setNotes(e.target.value)} />
          {mode === 'reject' && <FileDrop label="صور توضيحية (اختياري)" accept=".jpg,.jpeg,.png,.pdf" maxMB={20} files={photos} onChange={setPhotos} />}
        </div>
      </Modal>
    </Card>
  );
}

const CRITERIA = [['qualityRating', 'جودة التعويض'], ['deliveryRating', 'الالتزام بالموعد'], ['communicationRating', 'التواصل']] as const;

function RatingCard({ order }: { order: Order }) {
  const [scores, setScores] = useState({ qualityRating: 0, deliveryRating: 0, communicationRating: 0 });
  const [comment, setComment] = useState('');
  const send = useAction(() => api.post(`/orders/${order.orderId}/rating`, { ...scores, comment: comment.trim() || undefined }), { success: 'شكراً على تقييمك' });
  const rating = order.rating as Dto<'LabRating'> | null;
  return (
    <Card title="تقييم المخبر">
      {rating ? (
        <div className="space-y-2">
          {CRITERIA.map(([key, label]) => <div key={key} className="flex justify-between"><span>{label}</span><Stars value={rating[key]} /></div>)}
          {rating.comment && <p className="rounded-lg bg-canvas p-2">{rating.comment}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          {CRITERIA.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between"><span>{label}</span><Stars size={22} value={scores[key]} onChange={(v) => setScores({ ...scores, [key]: v })} /></div>
          ))}
          <Textarea label="تعليق (اختياري)" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button icon={Star} loading={send.isPending} disabled={Object.values(scores).some((v) => !v)} onClick={() => send.mutate()}>إرسال التقييم</Button>
        </div>
      )}
    </Card>
  );
}

function View({ order }: { order: Order }) {
  const id = order.orderId;
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'send' | 'cancel' | 'rejectOffer' | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const status = order.orderStatus;
  const close = () => setDialog(null);
  const offers = order.offers as Dto<'PriceOffer'>[];
  const directOffer = status === 'OFFER_SENT' ? offers.find((o) => o.offerStatus === 'PENDING' && !o.postId) : undefined;
  const posts = usePage<Dto<'MarketplacePost'>>('/marketplace/posts', { limit: 100 }, { enabled: status === 'OPEN_IN_MARKETPLACE' });
  const post = posts.data?.data.find((p) => p.orderId === id && p.postStatus === 'OPEN');

  const send = useAction((laboratoryId: number) => api.post(`/orders/${id}/send-direct`, { laboratoryId }), { success: 'أُرسل الطلب إلى المخبر', onSuccess: close });
  const publish = useAction(() => api.post('/marketplace/posts', { orderId: id }), { success: 'نُشر الطلب في سوق العمل' });
  const cancel = useAction((reason: string) => api.post(`/orders/${id}/cancel`, { reason: reason || undefined }), { success: 'أُلغي الطلب', onSuccess: close });
  const acceptOffer = useAction((offerId: number) => api.post(`/offers/${offerId}/accept`), { success: 'تم الاتفاق مع المخبر' });
  const rejectOffer = useAction((reason: string) => api.post(`/offers/${directOffer!.offerId}/reject`, { reason: reason || undefined }), { success: 'رُفض العرض وأُغلق الطلب', onSuccess: close });
  const upload = useAction(
    () => {
      const body = new FormData();
      body.append('purpose', 'ADDITIONAL_REFERENCE');
      files.forEach((f) => body.append('files', f));
      return api.post(`/orders/${id}/attachments`, body);
    },
    { success: 'رُفعت الملفات', onSuccess: () => setFiles([]) },
  );
  const remove = useAction((attachmentId: number) => api.delete(`/orders/${id}/attachments/${attachmentId}`), { success: 'حُذف الملف' });

  const dispatchable = status === 'DRAFT' || status === 'REJECTED_BY_LAB';
  const cancellable = ['DRAFT', 'PENDING_LAB_OFFER', 'OPEN_IN_MARKETPLACE', 'OFFER_SENT', 'REJECTED_BY_LAB'].includes(status);
  const closed = ['CANCELLED', 'OFFER_REJECTED_CLOSED', 'COMPLETED'].includes(status);

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3"><span className="code">{orderCode(id)}</span><Pill entry={ORDER_STATUS[status]} /></span>}
        crumbs={[{ label: 'طبيب الأسنان', to: '/dentist' }, { label: 'الحالات', to: '/dentist/orders' }, { label: <span className="code">{orderCode(id)}</span> }]}
        actions={
          <>
            {dispatchable && <Button icon={Send} onClick={() => setDialog('send')}>{status === 'DRAFT' ? 'إرسال مباشر' : 'إعادة الإرسال لمخبر'}</Button>}
            {dispatchable && <Button variant="teal" icon={Store} loading={publish.isPending} onClick={() => publish.mutate()}>نشر في السوق</Button>}
            {status === 'DRAFT' && <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/dentist/orders/${id}/edit`)}>تعديل</Button>}
            {post && <ButtonLink to={`/dentist/marketplace/${post.postId}`} variant="teal" icon={Store}>مقارنة العروض ({post.offersCount})</ButtonLink>}
            {cancellable && <Button variant="danger-outline" icon={Ban} onClick={() => setDialog('cancel')}>إلغاء الطلب</Button>}
          </>
        }
      />
      {order.rejectionReason && (
        <p className="mb-4 rounded-xl border border-danger/30 bg-danger-soft p-3"><b className="text-danger-ink">سبب الرفض: </b>{order.rejectionReason}</p>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          {directOffer && (
            <Card title="عرض السعر من المخبر" className="border-primary">
              <Info columns={3} items={[
                ['المخبر', directOffer.laboratoryName],
                ['السعر', <span className="code text-lg">{formatMoney(directOffer.proposedPrice, directOffer.currency)}</span>],
                ['موعد التسليم المقترح', formatDate(directOffer.estimatedDeliveryDate)],
                ['ملاحظات', directOffer.notes],
              ]} />
              <div className="mt-3 flex gap-2">
                <Button icon={Check} loading={acceptOffer.isPending} onClick={() => acceptOffer.mutate(directOffer.offerId)}>قبول العرض</Button>
                <Button variant="danger-outline" icon={X} onClick={() => setDialog('rejectOffer')}>رفض العرض</Button>
              </div>
            </Card>
          )}
          {status === 'DELIVERED_AWAITING_INSPECTION' && <Inspection order={order} />}
          {order.invoice && <InvoiceCard invoice={order.invoice as Dto<'Invoice'>} base="/dentist/invoices" />}
          {status === 'COMPLETED' && <RatingCard order={order} />}

          <Card title="المواصفات"><ItemsSpec items={order.items} instructions={order.generalInstructions} /></Card>
          <Card title="المرفقات">
            <div className="space-y-3">
              <FileList
                files={attachmentEntries(order.attachments)}
                onRemove={status === 'DRAFT' ? (f) => remove.mutate(Number(f.key)) : undefined}
              />
              {!closed && (
                <>
                  <FileDrop label="إضافة ملفات" accept={MEDICAL_ACCEPT} maxMB={100} files={files} onChange={setFiles} />
                  {files.length > 0 && <Button loading={upload.isPending} onClick={() => upload.mutate()}>رفع الملفات</Button>}
                </>
              )}
            </div>
          </Card>
          <DeliveryHistory deliveries={order.deliveries} inspections={order.inspections} />
          {offers.length > 0 && !directOffer && (
            <Card title="عروض الأسعار">
              <ul className="space-y-2">
                {offers.map((o) => (
                  <li key={o.offerId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
                    <span className="font-medium">{o.laboratoryName}</span>
                    <span className="code">{formatMoney(o.proposedPrice, o.currency)}</span>
                    <span className="text-ink-muted">{formatDate(o.estimatedDeliveryDate)}</span>
                    <Pill entry={OFFER_STATUS[o.offerStatus]} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="الملاحظات"><Notes orderId={id} notes={order.notes} canAdd /></Card>
        </div>
        <div className="space-y-4">
          <Card title="ملخص الطلب">
            <Info columns={1} items={[
              ['رمز المريض', <span className="code">{order.patientCode}</span>],
              ['نوع الطلب', ORDER_TYPE[order.orderType]],
              ['المخبر', order.laboratoryName],
              ['الموعد المطلوب', formatDate(order.requestedDeliveryDate)],
              ['الموعد المتفق عليه', formatDate(order.agreedDeliveryDate)],
              ['السعر المتفق عليه', <span className="code">{formatMoney(order.agreedPrice)}</span>],
              ['تاريخ الإنشاء', formatDate(order.createdAt)],
            ]} />
          </Card>
          <Card title="مراحل الطلب"><Timeline entries={order.timeline} /></Card>
        </div>
      </div>
      <SendDirectModal open={dialog === 'send'} onClose={close} loading={send.isPending} onSend={(l) => send.mutate(l)} />
      <ReasonModal open={dialog === 'cancel'} onClose={close} title="إلغاء الطلب" label="السبب (اختياري)" confirmLabel="تأكيد الإلغاء" danger loading={cancel.isPending} onConfirm={(r) => cancel.mutate(r)} />
      <ReasonModal open={dialog === 'rejectOffer'} onClose={close} title="رفض عرض السعر" label="السبب (اختياري)" confirmLabel="رفض وإغلاق الطلب" danger loading={rejectOffer.isPending} onConfirm={(r) => rejectOffer.mutate(r)}>
        <p className="text-ink-muted">رفض العرض المباشر يغلق الطلب نهائياً.</p>
      </ReasonModal>
    </>
  );
}

export default function DentistOrderDetail() {
  const { id } = useParams();
  const order = useApi<Order>(`/orders/${id}`, undefined, { refetchInterval: 30_000 });
  return <Query query={order}>{(data) => <View key={data.orderId} order={data} />}</Query>;
}
