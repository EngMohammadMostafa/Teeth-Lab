import { Link } from 'react-router-dom';
import type { Dto } from '@/api/types';
import { Pill } from '@/components/ui/Display';
import { POST_STATUS } from '@/lib/labels';
import { formatDate, orderCode } from '@/lib/utils';
import { summarize } from './marketplaceSummary';

/** A marketplace post never carries patient or dentist identity. */
export function PostCard({ post, base, footer }: { post: Dto<'MarketplacePost'>; base: string; footer?: string }) {
  return (
    <Link to={`${base}/${post.postId}`} className="card flex flex-col gap-2 p-4 hover:border-primary">
      <div className="flex items-center justify-between gap-2">
        <span className="code font-semibold">{orderCode(post.orderId)}</span>
        <Pill entry={POST_STATUS[post.postStatus]} />
      </div>
      <p dir="ltr" className="text-end font-medium">{summarize(post.items)}</p>
      <p className="text-xs text-ink-muted">{post.clinicLocation} · التسليم المطلوب {formatDate(post.requestedDeliveryDate)}</p>
      <p className="mt-auto flex justify-between border-t border-line pt-2 text-xs">
        <span>نُشر {formatDate(post.publicationDate)}</span>
        <span className="font-medium text-primary">{footer ?? `${post.offersCount} عرض`}</span>
      </p>
    </Link>
  );
}
