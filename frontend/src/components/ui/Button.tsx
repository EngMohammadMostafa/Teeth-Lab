import { Loader2, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '@/lib/utils';

const VARIANTS = {
  primary: 'bg-primary text-white hover:bg-primary-dark',
  teal: 'bg-teal text-white hover:bg-teal-dark',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  ghost: 'text-ink-muted hover:bg-slate-100 hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger-ink',
  'danger-outline': 'border border-danger/40 bg-surface text-danger hover:bg-danger-soft',
};
const SIZES = { sm: 'h-8 gap-1.5 px-3 text-xs', md: 'h-10 gap-2 px-4 text-sm', lg: 'h-12 gap-2 px-6 text-base' };

interface Look {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  icon?: LucideIcon;
}

const look = ({ variant = 'primary', size = 'md' }: Look, className?: string) =>
  cn(
    'inline-flex items-center justify-center rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
    VARIANTS[variant],
    SIZES[size],
    className,
  );

export function Button({
  variant, size, icon: Icon, loading, className, children, disabled, type = 'button', ...rest
}: Look & ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button type={type} className={look({ variant, size }, className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon && <Icon className="h-4 w-4" />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, icon: Icon, className, children, ...rest }: Look & LinkProps) {
  return (
    <Link className={look({ variant, size }, className)} {...rest}>
      {Icon && <Icon className="h-4 w-4" />}
      {children}
    </Link>
  );
}
