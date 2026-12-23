import { cn } from '@/lib/utils';

/** Geometric tooth split by clean angles into the two brand colours with white separators. */
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Teeth Lab">
      <path fill="#2563EB" d="M5 13 13 5h9l2 2v17l-3 2-4 17h-5L9 30 5 22Z" />
      <path fill="#0F766E" d="M43 13 35 5h-9l-2 2v17l3 2 4 17h5l3-13 4-8Z" />
      <path stroke="#FFFFFF" strokeWidth="2.4" fill="none" d="M24 4v21M6 16l18 8 18-8" />
    </svg>
  );
}

export function TeethLabLogo({ variant = 'horizontal', className }: { variant?: 'horizontal' | 'vertical' | 'icon'; className?: string }) {
  if (variant === 'icon') return <span className={className}><Mark size={32} /></span>;
  const vertical = variant === 'vertical';
  return (
    <span className={cn('inline-flex items-center gap-2', vertical && 'flex-col', className)}>
      <Mark size={vertical ? 56 : 34} />
      <span className={cn('flex flex-col leading-tight', vertical && 'items-center')}>
        <span dir="ltr" className={cn('font-num font-bold tracking-tight', vertical ? 'text-2xl' : 'text-lg')}>
          <span className="text-primary">Teeth</span> <span className="text-teal">Lab</span>
        </span>
        <span className="text-[11px] text-ink-muted">تيث لاب</span>
      </span>
    </span>
  );
}
