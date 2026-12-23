import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApi, usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { FileList } from '@/components/domain/Files';
import { PostCard } from '@/components/domain/marketplace';
import { OfferForm } from '@/components/domain/OfferForm';
import { attachmentEntries, ItemsSpec } from '@/components/domain/order';
import { ButtonLink } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pagination, Pill, Query, Tabs } from '@/components/ui/Display';
import { Select } from '@/components/ui/Field';
import { OFFER_STATUS, POST_STATUS } from '@/lib/labels';
import { formatDate, formatMoney, orderCode } from '@/lib/utils';

export default function LabMarketplace() {
  const [status, setStatus] = useState<'OPEN' | 'AWARDED' | 'CLOSED'>('OPEN');
  const [prosthesisTypeId, setType] = useState('');
  const [material, setMaterial] = useState('');
  const [page, setPage] = useState(1);
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const list = usePage<Dto<'MarketplacePost'>>('/marketplace/posts', { page, limit: 12, status, prosthesisTypeId, material });
  return (
    <>
      <PageHeader title="سوق العمل" subtitle="طلبات مفتوحة تطابق أنواع التعويضات التي يقدمها مخبرك" />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ value: 'OPEN', label: 'المتاحة' }, { value: 'AWARDED', label: 'عروضي: تم الاختيار' }, { value: 'CLOSED', label: 'عروضي: مغلقة' }]} />
      <div className="card my-4 flex flex-wrap gap-2 p-3">
        <div className="w-56"><Select aria-label="نوع التعويض" placeholder="كل التعويضات" value={prosthesisTypeId} onChange={(e) => { setType(e.target.value); setPage(1); }} options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))} /></div>
        <input className="control w-56" aria-label="المادة" placeholder="المادة، مثل Zirconia" value={material} onChange={(e) => { setMaterial(e.target.value); setPage(1); }} />
      </div>
      <Query query={list}>
        {({ data, meta }) => (
          <>
            {!data.length && <div className="card"><Empty title="لا توجد منشورات مطابقة" /></div>}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.map((p) => {
                const mine = p.offers[0];
                return <PostCard key={p.postId} post={p} base="/lab/marketplace" footer={mine ? `عرضك: ${OFFER_STATUS[mine.offerStatus][0]}` : 'قدم عرضك'} />;
              })}
            </div>
            {meta.totalPages > 1 && <div className="card mt-4"><Pagination meta={meta} onPage={setPage} /></div>}
          </>
        )}
      </Query>
    </>
  );
}

export function LabPostDetail() {
  const { id } = useParams();
  const query = useApi<Dto<'MarketplacePost'>>(`/marketplace/posts/${id}`);
  return (
    <Query query={query}>
      {(post) => {
        const mine = post.offers[0];
        return (
          <>
            <PageHeader
              title={<span className="flex items-center gap-3">منشور <span className="code">{orderCode(post.orderId)}</span><Pill entry={POST_STATUS[post.postStatus]} /></span>}
              subtitle={`${post.clinicLocation} · التسليم المطلوب ${formatDate(post.requestedDeliveryDate)}`}
              crumbs={[{ label: 'سوق العمل', to: '/lab/marketplace' }, { label: <span className="code">{orderCode(post.orderId)}</span> }]}
              actions={mine?.offerStatus === 'ACCEPTED' && <ButtonLink to={`/lab/orders/${post.orderId}`}>فتح الطلب</ButtonLink>}
            />
            <div className="space-y-4">
              {mine ? (
                <Card title="عرض مخبرك" actions={<Pill entry={OFFER_STATUS[mine.offerStatus]} />}>
                  <Info columns={3} items={[['السعر', <span className="code text-lg">{formatMoney(mine.proposedPrice, mine.currency)}</span>], ['موعد التسليم', formatDate(mine.estimatedDeliveryDate)], ['ملاحظات', mine.notes]]} />
                </Card>
              ) : post.postStatus === 'OPEN' ? (
                <Card title="قدم عرض سعر"><OfferForm path={`/marketplace/posts/${post.postId}/offers`} suggestedDate={post.requestedDeliveryDate} /></Card>
              ) : null}
              <Card title="المواصفات"><ItemsSpec items={post.items} /></Card>
              <Card title="الملفات"><FileList files={attachmentEntries(post.attachments)} /></Card>
            </div>
          </>
        );
      }}
    </Query>
  );
}
