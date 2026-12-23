import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { FileList } from '@/components/domain/Files';
import { HoursList } from '@/components/domain/WorkingHoursEditor';
import { Button } from '@/components/ui/Button';
import { Card, Info, PageHeader, Pill, Query } from '@/components/ui/Display';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { DOCUMENT_TYPE, ROLE, VERIFICATION_STATUS } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';

const LABELS: Record<string, string> = {
  phone: 'رقم الهاتف', specialization: 'الاختصاص', clinicName: 'اسم العيادة', clinicLocation: 'عنوان العيادة',
  laboratoryName: 'اسم المخبر', address: 'العنوان', contactInfo: 'معلومات التواصل',
};

export default function VerificationDetail() {
  const { id } = useParams();
  const [rejecting, setRejecting] = useState(false);
  const request = useApi<Dto<'VerificationRequest'>>(`/admin/verifications/${id}`);
  const approve = useAction(() => api.post(`/admin/verifications/${id}/approve`), { success: 'تم اعتماد الحساب وتفعيله' });
  const reject = useAction(
    (rejectionReason: string) => api.post(`/admin/verifications/${id}/reject`, { rejectionReason }),
    { success: 'تم رفض الطلب وإشعار مقدمه', onSuccess: () => setRejecting(false) },
  );
  return (
    <Query query={request}>
      {(v) => {
        const details = v.professionalDetails as unknown as Record<string, unknown> & {
          workingHours?: Dto<'WorkingHour'>[]; prosthesisTypes?: Dto<'ProsthesisType'>[];
        };
        return (
          <>
            <PageHeader
              title={v.applicantName}
              subtitle={`${ROLE[v.applicantRole]} · قُدم ${formatDateTime(v.submittedAt)}`}
              crumbs={[{ label: 'طلبات الاعتماد', to: '/admin/verifications' }, { label: v.applicantName }]}
              actions={
                v.verificationStatus === 'PENDING' ? (
                  <>
                    <Button icon={Check} loading={approve.isPending} onClick={() => approve.mutate()}>قبول</Button>
                    <Button variant="danger-outline" icon={X} onClick={() => setRejecting(true)}>رفض</Button>
                  </>
                ) : <Pill entry={VERIFICATION_STATUS[v.verificationStatus]} />
              }
            />
            {v.rejectionReason && <p className="mb-4 rounded-xl border border-danger/30 bg-danger-soft p-3"><b className="text-danger-ink">سبب الرفض: </b>{v.rejectionReason}</p>}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="البيانات المهنية">
                <Info items={[
                  ['البريد الإلكتروني', <span dir="ltr">{v.applicantEmail}</span>],
                  ...Object.entries(LABELS).filter(([k]) => details[k]).map(([k, label]): [string, string] => [label, String(details[k])]),
                  ...(details.prosthesisTypes ? [['أنواع التعويضات', <span dir="ltr">{details.prosthesisTypes.map((t) => t.name).join('، ')}</span>] as [string, JSX.Element]] : []),
                ]} />
              </Card>
              <Card title="أوقات العمل">
                <HoursList hours={details.workingHours ?? []} />
              </Card>
              <Card title="الوثائق المرفوعة" className="lg:col-span-2">
                <FileList files={v.documents.map((d) => ({ key: d.documentId, name: d.fileName, note: DOCUMENT_TYPE[d.documentType] ?? d.documentType, downloadUrl: d.fileUrl }))} />
              </Card>
            </div>
            <ReasonModal open={rejecting} onClose={() => setRejecting(false)} title="رفض طلب الاعتماد" label="سبب الرفض (يظهر لمقدم الطلب)" confirmLabel="تأكيد الرفض" minLength={5} danger loading={reject.isPending} onConfirm={(r) => reject.mutate(r)} />
          </>
        );
      }}
    </Query>
  );
}
