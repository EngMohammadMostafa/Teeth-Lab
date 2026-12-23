import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useAction, useApi, usePage } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { PostCard } from '@/components/domain/marketplace';
import { ItemsSpec } from '@/components/domain/order';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, Empty, PageHeader, Pagination, Pill, Query, Stars, Table, Tabs } from '@/components/ui/Display';
import { Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { OFFER_STATUS, POST_STATUS } from '@/lib/labels';
import { formatDate, formatMoney, orderCode } from '@/lib/utils';

function PublishModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [orderId, setOrderId] = useState('');
  const navigate = useNavigate();
  const drafts = usePage<Dto<'ProsthesisOrderSummary'>>('/orders', { status: 'DRAFT', limit: 100 }, { enabled: open });
  const publish = useAction(() => api.post<Dto<'MarketplacePost'>>('/marketplace/posts', { orderId: Number(orderId) }), {
    success: 'نُشر الطلب',
    onSuccess: (post) => navigate(`/dentist/marketplace/${post.postId}`),
  });
  return (
    <Modal open={open} onClose={onClose} title="نشر طلب جاهز" footer={<Button disabled={!orderId} loading={publish.isPending} onClick={() => publish.mutate()}>نشر</Button>}>
      {drafts.data && !drafts.data.data.length ? (
        <Empty title="لا توجد مسودات جاهزة للنشر" action={<ButtonLink to="/dentist/orders/new">إنشاء طلب</ButtonLink>} />
      ) : (
        <Select label="اختر المسودة" placeholder="اختر طلباً" value={orderId} onChange={(e) => setOrderId(e.target.value)} options={(drafts.data?.data ?? []).map((o) => ({ value: o.orderId, label: `${orderCode(o.orderId)} — ${o.patientCode} — ${o.prosthesisSummary}` }))} />
      )}
    </Modal>
  );
}

export default function DentistMarketplace() {
  const [status, setStatus] = useState<'' | 'OPEN' | 'AWARDED' | 'CLOSED'>('');
  const [page, setPage] = useState(1);
  const [publishing, setPublishing] = useState(false);
  const list = usePage<Dto<'MarketplacePost'>>('/marketplace/posts', { page, limit: 12, status });
  return (
    <>
      <PageHeader title="سوق العمل" subtitle="منشوراتك وعروض المخابر عليها" actions={<Button onClick={() => setPublishing(true)}>نشر طلب جاهز</Button>} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ value: '', label: 'الكل' }, { value: 'OPEN', label: 'مفتوحة' }, { value: 'AWARDED', label: 'تم الاختيار' }, { value: 'CLOSED', label: 'مغلقة' }]} />
      <div className="mt-4">
        <Query query={list}>
          {({ data, meta }) => (
            <>
              {!data.length && <div className="card"><Empty title="لا توجد منشورات" /></div>}
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {data.map((p) => <PostCard key={p.postId} post={p} base="/dentist/marketplace" />)}
              </div>
              {meta.totalPages > 1 && <div className="card mt-4"><Pagination meta={meta} onPage={setPage} /></div>}
            </>
          )}
        </Query>
      </div>
      <PublishModal open={publishing} onClose={() => setPublishing(false)} />
    </>
  );
}

function Offers({ post }: { post: Dto<'MarketplacePost'> }) {
  const navigate = useNavigate();
  const [rejecting, setRejecting] = useState<number | null>(null);
  const labIds = [...new Set(post.offers.map((o) => o.laboratoryId))];
  // Specialties come from the public laboratory profile.
  const labs = useQueries({
    queries: labIds.map((id) => ({
      queryKey: [`/laboratories/${id}`, {}],
      queryFn: () => api.get<Data<'/laboratories/{laboratoryId}', 'get'>>(`/laboratories/${id}`),
    })),
  });
  const typesOf = (labId: number) => {
    const lab = labs[labIds.indexOf(labId)]?.data?.laboratory as Dto<'LaboratoryProfile'> | undefined;
    return lab?.prosthesisTypes.map((t) => t.name).join(', ') ?? '...';
  };
  const accept = useAction((offerId: number) => api.post(`/offers/${offerId}/accept`), {
    success: 'تم اختيار المخبر',
    onSuccess: () => navigate(`/dentist/orders/${post.orderId}`),
  });
  const reject = useAction((reason: string) => api.post(`/offers/${rejecting}/reject`, { reason: reason || undefined }), {
    success: 'رُفض العرض',
    onSuccess: () => setRejecting(null),
  });
  return (
    <Card title={`مقارنة العروض (${post.offers.length})`} flush>
      <Table
        rows={post.offers}
        rowKey={(o) => o.offerId}
        empty={<Empty title="لم تصل عروض بعد" hint="ستصلك إشعارات عند وصول أي عرض." />}
        columns={[
          { header: 'المخبر', cell: (o) => <span className="font-medium">{o.laboratoryName}</span> },
          { header: 'التقييم', cell: (o) => { const r = o.laboratoryRating as Dto<'LabRatingSummary'>; return r.totalRatings ? <span className="flex items-center gap-1"><Stars value={r.overallAverage} /><span className="code text-xs">({r.totalRatings})</span></span> : <span className="text-xs text-ink-muted">جديد</span>; } },
          { header: 'الاختصاصات', cell: (o) => <span dir="ltr" className="line-clamp-2 block max-w-[220px] text-xs text-ink-muted">{typesOf(o.laboratoryId)}</span> },
          { header: 'السعر', cell: (o) => <span className="code font-semibold">{formatMoney(o.proposedPrice, o.currency)}</span> },
          { header: 'التسليم', cell: (o) => formatDate(o.estimatedDeliveryDate) },
          { header: 'ملاحظات', cell: (o) => <span className="block max-w-[180px] text-xs">{o.notes ?? '—'}</span> },
          {
            header: '',
            cell: (o) => o.offerStatus === 'PENDING' && post.postStatus === 'OPEN' ? (
              <div className="flex gap-1">
                <Button size="sm" icon={Check} loading={accept.isPending && accept.variables === o.offerId} onClick={() => accept.mutate(o.offerId)}>قبول</Button>
                <Button size="sm" variant="ghost" icon={X} onClick={() => setRejecting(o.offerId)}>رفض</Button>
              </div>
            ) : <Pill entry={OFFER_STATUS[o.offerStatus]} />,
          },
        ]}
      />
      <ReasonModal open={rejecting !== null} onClose={() => setRejecting(null)} title="رفض العرض" label="السبب (اختياري)" confirmLabel="رفض" danger loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} />
    </Card>
  );
}

export function DentistPostDetail() {
  const { id } = useParams();
  const query = useApi<Dto<'MarketplacePost'>>(`/marketplace/posts/${id}`, undefined, { refetchInterval: 30_000 });
  const close = useAction(() => api.patch(`/marketplace/posts/${id}/close`), { success: 'أُغلق المنشور وعاد الطلب مسودة' });
  return (
    <Query query={query}>
      {(post) => (
        <>
          <PageHeader
            title={<span className="flex items-center gap-3">منشور <span className="code">{orderCode(post.orderId)}</span><Pill entry={POST_STATUS[post.postStatus]} /></span>}
            crumbs={[{ label: 'سوق العمل', to: '/dentist/marketplace' }, { label: <span className="code">{orderCode(post.orderId)}</span> }]}
            actions={
              <>
                <ButtonLink variant="secondary" to={`/dentist/orders/${post.orderId}`}>عرض الطلب</ButtonLink>
                {post.postStatus === 'OPEN' && <Button variant="danger-outline" loading={close.isPending} onClick={() => close.mutate()}>إغلاق المنشور</Button>}
              </>
            }
          />
          <div className="space-y-4">
            <Offers post={post} />
            <Card title="المواصفات المنشورة"><ItemsSpec items={post.items} /></Card>
          </div>
        </>
      )}
    </Query>
  );
}
