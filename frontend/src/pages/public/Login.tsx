import { zodResolver } from '@hookform/resolvers/zod';
import { AtSign, Lock } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { errorMessage } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { AuthLayout } from './AuthLayout';

const schema = z.object({
  identifier: z.string().trim().min(3, 'أدخل البريد الإلكتروني أو رقم الهاتف'),
  password: z.string().min(1, 'أدخل كلمة المرور'),
});

export default function Login() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { identifier: '', password: '' } });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ identifier, password }) => {
    setError(null);
    try {
      const home = await signIn(identifier, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from?.startsWith(home) ? from : home, { replace: true });
    } catch (e) {
      setError({ code: e instanceof ApiError ? e.code : 'UNKNOWN', message: errorMessage(e) });
    }
  });

  return (
    <AuthLayout title="تسجيل الدخول" subtitle="منصة إدارة وتتبع التعويضات السنية">
      <form className="space-y-4" onSubmit={submit} noValidate>
        {error && (
          <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-3 text-danger-ink">
            {error.message}
            {error.code === 'ACCOUNT_PENDING_VERIFICATION' && <Link to="/verification-pending" className="ms-1 font-medium underline">تفاصيل</Link>}
          </div>
        )}
        <Input label="البريد الإلكتروني أو رقم الهاتف" hint="رقم الهاتف متاح لمدير المخبر" dir="ltr" autoComplete="username" icon={<AtSign className="h-4 w-4" />} error={errors.identifier?.message} {...form.register('identifier')} />
        <Input type="password" label="كلمة المرور" dir="ltr" autoComplete="current-password" icon={<Lock className="h-4 w-4" />} error={errors.password?.message} {...form.register('password')} />
        <Button type="submit" className="w-full" loading={isSubmitting}>دخول</Button>
      </form>
      <p className="mt-5 text-center text-ink-muted">
        ليس لديك حساب؟ <Link to="/register" className="font-medium text-primary hover:underline">أنشئ حساباً</Link>
      </p>
    </AuthLayout>
  );
}
