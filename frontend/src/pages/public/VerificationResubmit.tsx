import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { DOCUMENT_ACCEPT, FileDrop, FileList } from '@/components/domain/Files';
import { TypeSelector } from '@/components/domain/TypeSelector';
import { hoursError, toHours, WorkingHoursEditor } from '@/components/domain/WorkingHoursEditor';
import { Button } from '@/components/ui/Button';
import { Query } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';
import { DOCUMENT_TYPE } from '@/lib/labels';
import { AuthLayout } from './AuthLayout';

const FIELDS = {
  DENTIST: [['fullName', 'الاسم الكامل'], ['phone', 'رقم الهاتف'], ['specialization', 'الاختصاص'], ['clinicName', 'اسم العيادة'], ['clinicLocation', 'عنوان العيادة']],
  LAB_MANAGER: [['fullName', 'اسم المدير'], ['phone', 'رقم الهاتف'], ['laboratoryName', 'اسم المخبر'], ['address', 'العنوان'], ['contactInfo', 'معلومات التواصل']],
} as const;

function ResubmitForm({ request }: { request: Dto<'VerificationRequest'> }) {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const role = request.applicantRole as keyof typeof FIELDS;
  const details = request.professionalDetails as unknown as Record<string, unknown> & {
    workingHours?: Dto<'WorkingHour'>[]; prosthesisTypes?: Dto<'ProsthesisType'>[];
  };
  const initial = Object.fromEntries(
    FIELDS[role].map(([key]) => [key, String((key === 'fullName' ? request.applicantName : details[key]) ?? '')]),
  );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [hours, setHours] = useState(toHours(details.workingHours ?? []));
  const [typeIds, setTypeIds] = useState((details.prosthesisTypes ?? []).filter((t) => t.isActive).map((t) => t.prosthesisTypeId));
  const [replacements, setReplacements] = useState<Record<number, File[]>>({});

  const resubmit = useAction(
    () => {
      const body = new FormData();
      const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v.trim() && v !== initial[k]));
      body.append(
        'updatedProfileData',
        JSON.stringify({ ...changed, workingHours: hours, ...(role === 'LAB_MANAGER' && typeIds.length ? { prosthesisTypeIds: typeIds } : {}) }),
      );
      const replaced = request.documents.filter((d) => replacements[d.documentId]?.length);
      body.append('replaceDocumentIds', JSON.stringify(replaced.map((d) => d.documentId)));
      for (const doc of replaced) {
        body.append('documentTypes', doc.documentType);
        body.append('documents', replacements[doc.documentId]![0]!);
      }
      return api.post('/auth/verification/resubmit', body);
    },
    {
      success: 'أعيد إرسال طلبك للمراجعة',
      onSuccess: () => {
        // Leave first: clearing the session would otherwise redirect this screen to /login.
        navigate('/verification-pending', { replace: true });
        void signOut();
      },
    },
  );

  return (
    <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); if (!hoursError(hours)) resubmit.mutate(); }}>
      <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-3">
        <p className="font-semibold text-danger-ink">سبب الرفض</p>
        <p>{request.rejectionReason}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS[role].map(([key, label]) => (
          <Input key={key} label={label} type={key === 'phone' ? 'tel' : 'text'} dir={key === 'contactInfo' ? 'auto' : undefined} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
        ))}
      </div>
      {role === 'LAB_MANAGER' && <TypeSelector value={typeIds} onChange={setTypeIds} />}
      <WorkingHoursEditor value={hours} onChange={setHours} error={hoursError(hours)} />
      <fieldset className="space-y-3">
        <legend className="mb-2 font-semibold">الوثائق (استبدل ما يلزم فقط)</legend>
        {request.documents.map((d) => (
          <div key={d.documentId} className="space-y-2 rounded-xl border border-line p-3">
            <p className="font-medium">{DOCUMENT_TYPE[d.documentType] ?? d.documentType}</p>
            <FileList files={[{ key: d.documentId, name: d.fileName, downloadUrl: d.fileUrl }]} />
            <FileDrop label="استبدال الوثيقة" accept={DOCUMENT_ACCEPT} maxMB={10} multiple={false} files={replacements[d.documentId] ?? []} onChange={(files) => setReplacements({ ...replacements, [d.documentId]: files })} />
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="secondary" onClick={() => void signOut()}>خروج</Button>
        <Button type="submit" loading={resubmit.isPending}>إعادة إرسال الطلب</Button>
      </div>
    </form>
  );
}

export default function VerificationResubmit() {
  const { restricted } = useAuth();
  const request = useApi<Dto<'VerificationRequest'>>('/auth/verification/me', undefined, { enabled: restricted });
  if (!restricted) return <Navigate to="/login" replace />;
  return (
    <AuthLayout wide title="تعديل طلب الاعتماد" subtitle="صحح البيانات أو استبدل الوثائق ثم أعد الإرسال.">
      <Query query={request}>{(data) => <ResubmitForm request={data} />}</Query>
    </AuthLayout>
  );
}
