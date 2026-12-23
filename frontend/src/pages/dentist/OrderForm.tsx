import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Save, Send, Store, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { api } from '@/api/client';
import { errorMessage, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { useQueryClient } from '@tanstack/react-query';
import { FdiChart } from '@/components/domain/FdiChart';
import { FileDrop, FileList, MEDICAL_ACCEPT } from '@/components/domain/Files';
import { labOptions, useLaboratories } from '@/components/domain/LabPicker';
import { attachmentEntries } from '@/components/domain/order';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, Query } from '@/components/ui/Display';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { daysFromNow, endOfDayIso, orderCode, toDateInput } from '@/lib/utils';

const VITA = ['A1', 'A2', 'A3', 'A3.5', 'A4', 'B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3', 'C4', 'D2', 'D3', 'D4', 'BL1', 'BL2'];
const MATERIALS = ['Monolithic Zirconia', 'Layered Zirconia', 'Lithium Disilicate (E-Max)', 'PFM', 'PMMA', 'Titanium', 'Composite', 'Acrylic'];

const itemSchema = z.object({
  prosthesisTypeId: z.coerce.number({ invalid_type_error: 'اختر النوع' }).int().positive('اختر نوع التعويض'),
  fdiToothNumbers: z.array(z.number()).min(1, 'حدد سناً واحداً على الأقل من المخطط'),
  material: z.string().trim().min(1, 'المادة مطلوبة'),
  color: z.string().trim().min(1, 'اللون مطلوب'),
  measurements: z.string().max(2000),
  technicalSpecifications: z.string().max(2000),
});

const schema = z.object({
  patientCode: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/, 'رمز داخلي بأحرف لاتينية وأرقام فقط، دون اسم المريض'),
  requestedDeliveryDate: z.string().min(1, 'حدد الموعد').refine((v) => v >= daysFromNow(0), 'الموعد في الماضي'),
  generalInstructions: z.string().max(2000),
  items: z.array(itemSchema).min(1),
});
type Values = z.infer<typeof schema>;

const emptyItem = { prosthesisTypeId: 0, fdiToothNumbers: [], material: '', color: '', measurements: '', technicalSpecifications: '' };

function Form({ order }: { order?: Dto<'ProsthesisOrderDetail'> }) {
  const navigate = useNavigate();
  const toast = useToast();
  const queries = useQueryClient();
  const [params] = useSearchParams();
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  const labs = useLaboratories();
  const [laboratoryId, setLaboratoryId] = useState(params.get('laboratoryId') ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<'draft' | 'direct' | 'publish' | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: order
      ? {
          patientCode: order.patientCode,
          requestedDeliveryDate: toDateInput(new Date(order.requestedDeliveryDate)),
          generalInstructions: order.generalInstructions ?? '',
          items: order.items.map(({ prosthesisTypeId, fdiToothNumbers, material, color, measurements, technicalSpecifications }) => ({
            prosthesisTypeId, fdiToothNumbers, material, color, measurements, technicalSpecifications,
          })),
        }
      : { patientCode: '', requestedDeliveryDate: daysFromNow(10), generalInstructions: '', items: [emptyItem] },
  });
  const items = useFieldArray({ control: form.control, name: 'items' });
  const { errors } = form.formState;

  const save = (action: 'draft' | 'direct' | 'publish') =>
    form.handleSubmit(async (values) => {
      if (action === 'direct' && !laboratoryId) return toast('اختر المخبر قبل الإرسال', 'error');
      setBusy(action);
      let orderId = order?.orderId;
      try {
        const body = {
          requestedDeliveryDate: endOfDayIso(values.requestedDeliveryDate),
          generalInstructions: values.generalInstructions,
          items: values.items,
        };
        if (orderId) await api.put(`/orders/${orderId}`, body);
        else orderId = (await api.post<Dto<'ProsthesisOrderDetail'>>('/orders', { ...body, patientCode: values.patientCode })).orderId;

        if (files.length) {
          const upload = new FormData();
          upload.append('purpose', 'INITIAL_SPEC');
          files.forEach((f) => upload.append('files', f));
          await api.post(`/orders/${orderId}/attachments`, upload);
        }
        // Files are attached before dispatch so the laboratory sees them immediately.
        if (action === 'direct') await api.post(`/orders/${orderId}/send-direct`, { laboratoryId: Number(laboratoryId) });
        if (action === 'publish') await api.post('/marketplace/posts', { orderId });
        toast({ draft: 'حُفظت المسودة', direct: 'أُرسل الطلب إلى المخبر', publish: 'نُشر الطلب في سوق العمل' }[action]);
        await queries.invalidateQueries();
        navigate(`/dentist/orders/${orderId}`, { replace: true });
      } catch (e) {
        await queries.invalidateQueries();
        if (orderId && !order) {
          toast(`حُفظ الطلب ${orderCode(orderId)} كمسودة لكن تعذر إكمال العملية: ${errorMessage(e)}`, 'error');
          navigate(`/dentist/orders/${orderId}`, { replace: true });
        } else toast(errorMessage(e), 'error');
      } finally {
        setBusy(null);
      }
      return undefined;
    }, () => toast('راجع الحقول المظللة', 'error'))();

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => e.preventDefault()}>
      <Card title="بيانات الحالة">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input required dir="ltr" label="رمز المريض الداخلي" placeholder="PT-2026-041" hint="لا تكتب اسم المريض أو أي معلومة تعرّف به" disabled={Boolean(order)} error={errors.patientCode?.message} {...form.register('patientCode')} />
          <Input required type="date" label="تاريخ التسليم المطلوب" min={daysFromNow(0)} error={errors.requestedDeliveryDate?.message} {...form.register('requestedDeliveryDate')} />
          <div className="sm:col-span-2"><Textarea label="تعليمات عامة" {...form.register('generalInstructions')} /></div>
        </div>
      </Card>

      {items.fields.map((field, index) => {
        const teeth = form.watch(`items.${index}.fdiToothNumbers`);
        const itemErrors = errors.items?.[index];
        return (
          <Card key={field.id} title={`التعويض ${index + 1}`} actions={items.fields.length > 1 && <Button variant="danger-outline" size="sm" icon={Trash2} onClick={() => items.remove(index)}>حذف</Button>}>
            <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
              <div>
                <p className="mb-1 text-[13px] font-medium">الأسنان المعنية (FDI)<span className="text-danger">*</span></p>
                <FdiChart value={teeth} onToggle={(tooth) => { const current = form.getValues(`items.${index}.fdiToothNumbers`); form.setValue(`items.${index}.fdiToothNumbers`, current.includes(tooth) ? current.filter((t) => t !== tooth) : [...current, tooth].sort((a, b) => a - b), { shouldValidate: form.formState.isSubmitted }); }} />
                <p className="text-center text-xs text-ink-muted">المحدد: <span className="code">{teeth.join(', ') || '—'}</span></p>
                {itemErrors?.fdiToothNumbers && <p className="text-center text-xs text-danger">{itemErrors.fdiToothNumbers.message}</p>}
              </div>
              <div className="grid content-start gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Select
                    required label="نوع التعويض" placeholder="اختر النوع" error={itemErrors?.prosthesisTypeId?.message}
                    options={(types.data ?? []).map((t) => ({ value: t.prosthesisTypeId, label: t.name }))}
                    // Re-mount once the catalog arrives so a draft's saved value is applied.
                    key={types.data ? 'ready' : 'loading'}
                    {...form.register(`items.${index}.prosthesisTypeId`)}
                  />
                </div>
                <Input required dir="ltr" label="المادة" list="materials" error={itemErrors?.material?.message} {...form.register(`items.${index}.material`)} />
                <Input required dir="ltr" label="اللون (VITA)" list="vita" error={itemErrors?.color?.message} {...form.register(`items.${index}.color`)} />
                <Textarea label="القياسات" {...form.register(`items.${index}.measurements`)} />
                <Textarea label="المواصفات الفنية" {...form.register(`items.${index}.technicalSpecifications`)} />
              </div>
            </div>
          </Card>
        );
      })}
      <datalist id="materials">{MATERIALS.map((m) => <option key={m} value={m} />)}</datalist>
      <datalist id="vita">{VITA.map((m) => <option key={m} value={m} />)}</datalist>
      <Button variant="secondary" icon={Plus} onClick={() => items.append(emptyItem)}>إضافة تعويض آخر</Button>

      <Card title="المرفقات (اختياري)">
        {order && order.attachments.length > 0 && <div className="mb-3"><FileList files={attachmentEntries(order.attachments)} /></div>}
        <FileDrop label="أضف ملفات المسح ثلاثي الأبعاد أو الصور أو الأشعة" accept={MEDICAL_ACCEPT} maxMB={100} files={files} onChange={setFiles} />
      </Card>

      <Card title="الإرسال">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1">
            <Select label="المخبر (للإرسال المباشر)" placeholder="اختر مخبراً" value={laboratoryId} onChange={(e) => setLaboratoryId(e.target.value)} options={labOptions(labs.data?.data)} />
          </div>
          <Button icon={Send} loading={busy === 'direct'} disabled={Boolean(busy)} onClick={() => void save('direct')}>إرسال مباشر</Button>
          <Button variant="teal" icon={Store} loading={busy === 'publish'} disabled={Boolean(busy)} onClick={() => void save('publish')}>نشر في سوق العمل</Button>
          <Button variant="secondary" icon={Save} loading={busy === 'draft'} disabled={Boolean(busy)} onClick={() => void save('draft')}>حفظ كمسودة</Button>
        </div>
      </Card>
    </form>
  );
}

export default function OrderForm() {
  const { id } = useParams();
  const order = useApi<Dto<'ProsthesisOrderDetail'>>(`/orders/${id}`, undefined, { enabled: Boolean(id) });
  return (
    <>
      <PageHeader title={id ? `تعديل الطلب ${orderCode(Number(id))}` : 'طلب تعويض جديد'} crumbs={[{ label: 'طبيب الأسنان', to: '/dentist' }, { label: 'الطلبات', to: '/dentist/orders' }, { label: id ? orderCode(Number(id)) : 'طلب جديد' }]} />
      {id ? <Query query={order}>{(data) => <Form order={data} />}</Query> : <Form />}
    </>
  );
}
