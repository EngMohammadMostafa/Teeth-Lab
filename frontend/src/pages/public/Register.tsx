import { FlaskConical, Stethoscope } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';

const CHOICES = [
  { to: '/register/dentist', title: 'طبيب أسنان', text: 'أنشئ طلبات التعويضات وتابعها حتى الاستلام.', icon: Stethoscope, tone: 'bg-primary-soft text-primary' },
  { to: '/register/lab-manager', title: 'مدير مخبر', text: 'استقبل الطلبات ووزع المهام على فنييك.', icon: FlaskConical, tone: 'bg-teal-soft text-teal' },
];

export default function Register() {
  return (
    <AuthLayout title="إنشاء حساب جديد" subtitle="اختر نوع حسابك. يُفعّل الحساب بعد مراجعة وثائقك المهنية.">
      <div className="space-y-3">
        {CHOICES.map((c) => (
          <Link key={c.to} to={c.to} className="flex items-center gap-3 rounded-xl border border-line p-4 hover:border-primary">
            <span className={`rounded-xl p-3 ${c.tone}`}><c.icon className="h-6 w-6" /></span>
            <span>
              <span className="block font-semibold">{c.title}</span>
              <span className="block text-ink-muted">{c.text}</span>
            </span>
          </Link>
        ))}
      </div>
      <p className="mt-5 text-center text-ink-muted">
        لديك حساب؟ <Link to="/login" className="font-medium text-primary hover:underline">سجّل الدخول</Link>
      </p>
    </AuthLayout>
  );
}
