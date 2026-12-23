/** Invoice views shared by the dentist and the laboratory. */
import { CreditCard, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi, usePage } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pagination, Pill, Query, Table, Tabs } from '@/components/ui/Display';
import { INVOICE_STATUS, PAYMENT_STATUS } from '@/lib/labels';
import { formatDate, formatDateTime, formatMoney, orderCode } from '@/lib/utils';

type Invoice = Dto<'Invoice'>;

const LOCKED = 'يُفعّل الدفع بعد استلامك التعويض وتأكيد قبوله';

/** Disabled with an explanation until the dentist has accepted the delivered prosthesis. */
export function PayButton({ invoice }: { invoice: Invoice }) {
  const pay = useAction(() => api.post<Data<'/invoices/{invoiceId}/pay', 'post'>>(`/invoices/${invoice.invoiceId}/pay`), {
    onSuccess: ({ checkoutUrl }) => window.location.assign(checkoutUrl),
  });
  if (invoice.invoiceStatus === 'PAID') return null;
  return (
    <div>
      <span title={invoice.isPayable ? undefined : LOCKED} className="inline-block">
        <Button icon={invoice.isPayable ? CreditCard : Lock} disabled={!invoice.isPayable} loading={pay.isPending} onClick={() => pay.mutate()}>
          {invoice.invoiceStatus === 'PAYMENT_FAILED' ? 'إعادة محاولة الدفع' : 'ادفع الآن'}
        </Button>
      </span>
      {!invoice.isPayable && <p className="mt-1 text-xs text-ink-muted">{LOCKED}</p>}
    </div>
  );
}

export function InvoiceCard({ invoice, base }: { invoice: Invoice; base: string }) {
  return (
    <Card title="الفاتورة" actions={<Pill entry={INVOICE_STATUS[invoice.invoiceStatus]} />}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`${base}/${invoice.invoiceId}`} className="code font-semibold text-primary hover:underline">{invoice.invoiceNumber}</Link>
          <p className="code mt-1 block text-2xl font-semibold">{formatMoney(invoice.totalAmount, invoice.currency)}</p>
        </div>
        {base.startsWith('/dentist') && <PayButton invoice={invoice} />}
      </div>
    </Card>
  );
}

export function InvoiceList({ base, role }: { base: string; role: 'dentist' | 'lab' }) {
  const [status, setStatus] = useState<'' | Invoice['invoiceStatus']>('');
  const [page, setPage] = useState(1);
  const list = usePage<Invoice>('/invoices', { page, status });
  return (
    <>
      <PageHeader title="الفواتير" />
      <Card flush>
        <div className="px-3">
          <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[
            { value: '', label: 'الكل' }, { value: 'ISSUED', label: 'صادرة' }, { value: 'PAYABLE', label: 'مستحقة' },
            { value: 'PAID', label: 'مدفوعة' }, { value: 'PAYMENT_FAILED', label: 'فشل الدفع' },
          ]} />
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <Table
                rows={data}
                rowKey={(i) => i.invoiceId}
                empty={<Empty title="لا توجد فواتير" />}
                columns={[
                  { header: 'رقم الفاتورة', cell: (i) => <Link className="code font-medium text-primary hover:underline" to={`${base}/${i.invoiceId}`}>{i.invoiceNumber}</Link> },
                  { header: 'الطلب', cell: (i) => <span className="code">{orderCode(i.orderId)}</span> },
                  ...(role === 'dentist' ? [{ header: 'المخبر', cell: (i: Invoice) => i.laboratoryName }] : []),
                  { header: 'المبلغ', cell: (i) => <span className="code">{formatMoney(i.totalAmount, i.currency)}</span> },
                  { header: 'تاريخ الإصدار', cell: (i) => formatDate(i.issueDate) },
                  { header: 'الحالة', cell: (i) => <Pill entry={INVOICE_STATUS[i.invoiceStatus]} /> },
                ]}
              />
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}

export function InvoicePage({ base, orderBase }: { base: string; orderBase: string }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const result = params.get('payment');
  const query = useApi<Invoice>(`/invoices/${id}`);
  const status = query.data?.invoiceStatus;
  const refetch = query.refetch;

  // The order is settled by Stripe's webhook, which may arrive a moment after the redirect.
  useEffect(() => {
    if (result !== 'success' || status === 'PAID') return;
    const timer = setInterval(() => void refetch(), 2000);
    return () => clearInterval(timer);
  }, [result, status, refetch]);

  return (
    <Query query={query}>
      {(invoice) => (
        <>
          <PageHeader
            title={<span className="code">{invoice.invoiceNumber}</span>}
            crumbs={[{ label: 'الفواتير', to: base }, { label: <span className="code">{invoice.invoiceNumber}</span> }]}
            actions={<ButtonLink variant="secondary" to={`${orderBase}/${invoice.orderId}`}>عرض الطلب {orderCode(invoice.orderId)}</ButtonLink>}
          />
          {result && (
            <p role="status" className="mb-4 rounded-xl border border-line bg-surface p-3">
              {invoice.invoiceStatus === 'PAID' ? '✓ تم الدفع بنجاح وأُغلق الطلب.'
                : result === 'success' ? 'بانتظار تأكيد الدفع من Stripe...'
                  : result === 'failed' ? 'لم تكتمل عملية الدفع، يمكنك إعادة المحاولة.' : 'أُلغيت عملية الدفع.'}
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="تفاصيل الفاتورة" actions={<Pill entry={INVOICE_STATUS[invoice.invoiceStatus]} />}>
              <Info items={[
                ['المبلغ', <span className="code text-2xl">{formatMoney(invoice.totalAmount, invoice.currency)}</span>],
                ['المخبر', invoice.laboratoryName],
                ['تاريخ الإصدار', formatDateTime(invoice.issueDate)],
                ['تاريخ الدفع', formatDateTime(invoice.paidAt)],
              ]} />
              {base.startsWith('/dentist') && <div className="mt-4"><PayButton invoice={invoice} /></div>}
            </Card>
            <Card title="محاولات الدفع" flush>
              <Table
                rows={invoice.payments}
                rowKey={(p) => p.paymentId}
                empty={<Empty title="لا توجد عمليات دفع" />}
                columns={[
                  { header: 'المبلغ', cell: (p) => <span className="code">{formatMoney(p.amount, p.currency)}</span> },
                  { header: 'الحالة', cell: (p) => <Pill entry={PAYMENT_STATUS[p.paymentStatus]} /> },
                  { header: 'المرجع', cell: (p) => <span dir="ltr" className="block max-w-[160px] truncate font-num text-xs">{p.transactionReference ?? '—'}</span> },
                  { header: 'التاريخ', cell: (p) => formatDateTime(p.paymentDate) },
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </Query>
  );
}
