import type { ReactNode } from 'react';
import { TeethLabLogo } from '@/components/brand/TeethLabLogo';
import { cn } from '@/lib/utils';

export function AuthLayout({ title, subtitle, wide, children }: { title: string; subtitle?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 py-10">
      <TeethLabLogo variant="vertical" className="mb-6" />
      <main className={cn('card w-full p-6 md:p-8', wide ? 'max-w-3xl' : 'max-w-md')}>
        <h1 className="text-xl">{title}</h1>
        {subtitle && <p className="mt-1 text-ink-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
