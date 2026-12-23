import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api } from '@/api/client';
import { errorMessage } from '@/api/hooks';
import { TypeSelector } from '@/components/domain/TypeSelector';
import { DEFAULT_HOURS, hoursError, WorkingHoursEditor } from '@/components/domain/WorkingHoursEditor';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { AuthLayout } from './AuthLayout';
import { accountShape, appendDocuments, applyServerErrors, DocumentFields, required, samePassword, type Documents } from './registration';

const TYPES = ['LAB_LICENSE', 'COMMERCIAL_REGISTRY'];
const schema = z.object({ ...accountShape, laboratoryName: required, address: required, contactInfo: required }).refine(...samePassword);

export default function RegisterLab() {
  const navigate = useNavigate();
  const [hours, setHours] = useState(DEFAULT_HOURS);
  const [typeIds, setTypeIds] = useState<number[]>([]);
  const [documents, setDocuments] = useState<Documents>({});
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { fullName: '', email: '', phone: '', password: '', confirm: '', laboratoryName: '', address: '', contactInfo: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ confirm: _confirm, ...values }) => {
    setError('');
    if (hoursError(hours) || !typeIds.length || TYPES.some((t) => !documents[t]?.length)) return;
    const body = new FormData();
    Object.entries(values).forEach(([k, v]) => body.append(k, v));
    body.append('workingHours', JSON.stringify(hours));
    body.append('prosthesisTypeIds', JSON.stringify(typeIds));
    appendDocuments(body, documents);
    try {
      await api.post('/auth/register/lab-manager', body);
      navigate('/verification-pending', { replace: true });
    } catch (e) {
      applyServerErrors(form, e);
      setError(errorMessage(e));
    }
  }, () => setTried(true));

  return (
    <AuthLayout wide title="تسجيل مدير مخبر" subtitle="تُراجع إدارة المنصة وثائق المخبر قبل تفعيل الحساب.">
      <form className="space-y-5" noValidate onSubmit={(e) => { setTried(true); void submit(e); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input required label="اسم المدير" error={errors.fullName?.message} {...form.register('fullName')} />
          <Input required type="email" dir="ltr" label="البريد الإلكتروني" error={errors.email?.message} {...form.register('email')} />
          <Input required type="tel" dir="ltr" label="رقم هاتف المدير" hint="يمكنك الدخول به أيضاً" error={errors.phone?.message} {...form.register('phone')} />
          <Input required label="اسم المخبر" error={errors.laboratoryName?.message} {...form.register('laboratoryName')} />
          <Input required type="password" dir="ltr" label="كلمة المرور" autoComplete="new-password" error={errors.password?.message} {...form.register('password')} />
          <Input required type="password" dir="ltr" label="تأكيد كلمة المرور" autoComplete="new-password" error={errors.confirm?.message} {...form.register('confirm')} />
          <Input required label="عنوان المخبر" error={errors.address?.message} {...form.register('address')} />
          <Input required dir="auto" label="معلومات التواصل" error={errors.contactInfo?.message} {...form.register('contactInfo')} />
        </div>
        <TypeSelector value={typeIds} onChange={setTypeIds} error={tried && !typeIds.length ? 'اختر نوعاً واحداً على الأقل' : undefined} />
        <WorkingHoursEditor value={hours} onChange={setHours} error={hoursError(hours)} />
        <DocumentFields types={TYPES} value={documents} onChange={setDocuments} showErrors={tried} />
        {error && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-danger-ink">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/login" className="text-primary hover:underline">لديك حساب؟ سجّل الدخول</Link>
          <Button type="submit" size="lg" loading={isSubmitting}>إرسال طلب التسجيل</Button>
        </div>
      </form>
    </AuthLayout>
  );
}
