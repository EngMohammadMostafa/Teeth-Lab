import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/api/client';
import { useAction } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'مطلوب'),
    newPassword: z.string().min(8, '8 محارف على الأقل').max(72),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'كلمتا المرور غير متطابقتين' });

export function ChangePasswordCard() {
  const { signOut } = useAuth();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const change = useAction(
    ({ confirm: _confirm, ...body }: z.infer<typeof schema>) => api.patch('/auth/change-password', body),
    // Changing the password revokes every session, this one included.
    { success: 'تم تغيير كلمة المرور، سجّل الدخول من جديد', onSuccess: () => void signOut() },
  );
  const { errors } = form.formState;
  return (
    <Card title="تغيير كلمة المرور">
      <form className="space-y-3" onSubmit={form.handleSubmit((v) => change.mutate(v))} noValidate>
        <Input type="password" label="كلمة المرور الحالية" autoComplete="current-password" error={errors.currentPassword?.message} {...form.register('currentPassword')} />
        <Input type="password" label="كلمة المرور الجديدة" autoComplete="new-password" error={errors.newPassword?.message} {...form.register('newPassword')} />
        <Input type="password" label="تأكيد كلمة المرور الجديدة" autoComplete="new-password" error={errors.confirm?.message} {...form.register('confirm')} />
        <Button type="submit" variant="secondary" loading={change.isPending}>تغيير كلمة المرور</Button>
      </form>
    </Card>
  );
}
