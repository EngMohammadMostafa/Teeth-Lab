import { zodResolver } from '@hookform/resolvers/zod';
import { Send } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/api/client';
import { useAction } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { daysFromNow, endOfDayIso } from '@/lib/utils';

const schema = z.object({
  proposedPrice: z.coerce.number({ invalid_type_error: 'أدخل السعر' }).min(0.01, 'السعر يجب أن يكون أكبر من صفر'),
  currency: z.string(),
  estimatedDeliveryDate: z.string().min(1, 'حدد موعد التسليم').refine((v) => v >= daysFromNow(0), 'الموعد في الماضي'),
  notes: z.string().max(2000),
});

export function OfferForm({ path, suggestedDate }: { path: string; suggestedDate?: string }) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      proposedPrice: '' as unknown as number,
      currency: 'USD',
      estimatedDeliveryDate: suggestedDate && suggestedDate.slice(0, 10) >= daysFromNow(0) ? suggestedDate.slice(0, 10) : daysFromNow(7),
      notes: '',
    },
  });
  const send = useAction(
    (v: z.infer<typeof schema>) => api.post(path, { ...v, estimatedDeliveryDate: endOfDayIso(v.estimatedDeliveryDate) }),
    { success: 'أُرسل عرض السعر' },
  );
  const { errors } = form.formState;
  return (
    <form className="space-y-3" noValidate onSubmit={form.handleSubmit((v) => send.mutate(v))}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input required type="number" step="0.01" min="0.01" dir="ltr" label="السعر" error={errors.proposedPrice?.message} {...form.register('proposedPrice')} />
        <Select label="العملة" options={['USD', 'EUR', 'SYP', 'SAR', 'AED'].map((c) => ({ value: c, label: c }))} {...form.register('currency')} />
        <Input required type="date" min={daysFromNow(0)} label="موعد التسليم المقترح" error={errors.estimatedDeliveryDate?.message} {...form.register('estimatedDeliveryDate')} />
      </div>
      <Textarea label="ملاحظات" {...form.register('notes')} />
      <Button type="submit" icon={Send} loading={send.isPending}>إرسال العرض</Button>
    </form>
  );
}
