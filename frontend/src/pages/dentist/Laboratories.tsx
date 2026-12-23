import { MapPin, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi, usePage } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { HoursList } from '@/components/domain/WorkingHoursEditor';
import { ButtonLink } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pagination, Query, Stars } from '@/components/ui/Display';
import { SearchInput, Select } from '@/components/ui/Field';
import { formatDate } from '@/lib/utils';

const RatingLine = ({ summary }: { summary: Dto<'LabRatingSummary'> }) =>
  summary.totalRatings ? (
    <span className="flex items-center gap-1.5">
      <Stars value={summary.overallAverage} />
      <span className="code font-semibold">{summary.overallAverage}</span>
      <span className="text-xs text-ink-muted">({summary.totalRatings} تقييم)</span>
    </span>
  ) : (
    <span className="text-xs text-ink-muted">لا توجد تقييمات بعد</span>
  );

const Types = ({ types }: { types: Dto<'ProsthesisType'>[] }) => (
  <div className="flex flex-wrap gap-1.5">
    {types.map((t) => <span key={t.prosthesisTypeId} dir="ltr" className="rounded-full bg-teal-soft px-2 py-0.5 text-xs text-teal">{t.name}</span>)}
  </div>
);

export default function Laboratories() {
  const [filters, setFilters] = useState({ search: '', location: '', prosthesisTypeId: '', minRating: '' });
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => { setFilters({ ...filters, ...patch }); setPage(1); };
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const list = usePage<Dto<'LaboratoryProfile'>>('/laboratories', { page, limit: 12, ...filters });
  return (
    <>
      <PageHeader title="دليل المخابر" subtitle="مخابر معتمدة ونشطة. تُحدد الأسعار لكل طلب عبر عروض الأسعار." />
      <div className="card mb-4 flex flex-wrap gap-2 p-3">
        <SearchInput value={filters.search} onChange={(search) => set({ search })} placeholder="اسم المخبر" />
        <input className="control w-44" aria-label="الموقع" placeholder="المدينة أو الحي" value={filters.location} onChange={(e) => set({ location: e.target.value })} />
        <div className="w-48"><Select aria-label="نوع التعويض" placeholder="كل التعويضات" value={filters.prosthesisTypeId} onChange={(e) => set({ prosthesisTypeId: e.target.value })} options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))} /></div>
        <div className="w-40"><Select aria-label="الحد الأدنى للتقييم" placeholder="كل التقييمات" value={filters.minRating} onChange={(e) => set({ minRating: e.target.value })} options={[4, 3, 2].map((n) => ({ value: n, label: `${n} نجوم فأكثر` }))} /></div>
      </div>
      <Query query={list}>
        {({ data, meta }) => (
          <>
            {!data.length && <div className="card"><Empty title="لا توجد مخابر مطابقة" /></div>}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.map((lab) => (
                <Link key={lab.laboratoryId} to={`/dentist/laboratories/${lab.laboratoryId}`} className="card space-y-3 p-4 hover:border-primary">
                  <div>
                    <h2 className="text-base">{lab.laboratoryName}</h2>
                    <p className="flex items-center gap-1 text-ink-muted"><MapPin className="h-3.5 w-3.5" />{lab.address}</p>
                  </div>
                  <RatingLine summary={lab.ratingSummary} />
                  <Types types={lab.prosthesisTypes.filter((t) => t.isActive)} />
                </Link>
              ))}
            </div>
            {meta.totalPages > 1 && <div className="card mt-4"><Pagination meta={meta} onPage={setPage} /></div>}
          </>
        )}
      </Query>
    </>
  );
}

export function LaboratoryDetail() {
  const { id } = useParams();
  const query = useApi<Data<'/laboratories/{laboratoryId}', 'get'>>(`/laboratories/${id}`);
  return (
    <Query query={query}>
      {(data) => {
        const lab = data.laboratory as Dto<'LaboratoryProfile'>;
        const reviews = data.reviews as Dto<'LabRating'>[];
        const summary = lab.ratingSummary;
        return (
          <>
            <PageHeader
              title={lab.laboratoryName}
              subtitle={lab.address}
              crumbs={[{ label: 'دليل المخابر', to: '/dentist/laboratories' }, { label: lab.laboratoryName }]}
              actions={<ButtonLink to={`/dentist/orders/new?laboratoryId=${lab.laboratoryId}`} icon={Send}>إرسال طلب مباشر</ButtonLink>}
            />
            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="معلومات المخبر" className="lg:col-span-2">
                <Info items={[['العنوان', lab.address], ['التواصل', <span dir="ltr">{lab.contactInfo}</span>]]} />
                <p className="mb-2 mt-4 text-xs text-ink-muted">أنواع التعويضات</p>
                <Types types={lab.prosthesisTypes.filter((t) => t.isActive)} />
              </Card>
              <Card title="أوقات العمل"><HoursList hours={lab.workingHours} /></Card>
              <Card title="التقييم">
                <RatingLine summary={summary} />
                {summary.totalRatings > 0 && (
                  <div className="mt-3 space-y-2">
                    {([['الجودة', summary.qualityAverage], ['الالتزام بالموعد', summary.deliveryAverage], ['التواصل', summary.communicationAverage]] as const).map(([label, value]) => (
                      <div key={label} className="flex items-center justify-between"><span>{label}</span><span className="flex items-center gap-2"><Stars value={value} /><span className="code">{value}</span></span></div>
                    ))}
                  </div>
                )}
              </Card>
              <Card title="آراء الأطباء" className="lg:col-span-2">
                {!reviews.length ? <Empty title="لا توجد مراجعات بعد" /> : (
                  <ul className="space-y-2">
                    {reviews.map((r) => (
                      <li key={r.ratingId} className="rounded-xl border border-line p-3">
                        <div className="flex justify-between gap-2"><span className="font-medium">{r.dentistName}</span><Stars value={(r.qualityRating + r.deliveryRating + r.communicationRating) / 3} /></div>
                        {r.comment && <p className="mt-1">{r.comment}</p>}
                        <p className="mt-1 text-xs text-ink-muted">{formatDate(r.ratingDate)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        );
      }}
    </Query>
  );
}
