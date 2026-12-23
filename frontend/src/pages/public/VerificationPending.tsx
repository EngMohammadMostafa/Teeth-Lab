import { Clock } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';
import { AuthLayout } from './AuthLayout';

export default function VerificationPending() {
  return (
    <AuthLayout title="طلبك قيد المراجعة">
      <div className="space-y-4 text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-warning-soft text-warning">
          <Clock className="h-8 w-8" />
        </span>
        <p>استلمنا طلبك ووثائقك، وستراجعها إدارة المنصة.</p>
        <p className="text-ink-muted">المدة المستهدفة للمراجعة <span className="code">24</span> ساعة، وهي مدة تقديرية غير مضمونة. بعد الموافقة يمكنك تسجيل الدخول مباشرة.</p>
        <ButtonLink to="/login" variant="secondary">العودة إلى تسجيل الدخول</ButtonLink>
      </div>
    </AuthLayout>
  );
}
