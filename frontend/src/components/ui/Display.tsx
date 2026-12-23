import { ChevronLeft, ChevronRight, Inbox, Loader2, Star, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '@/api/hooks';
import type { Meta } from '@/api/types';
import type { Tone } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { Button } from './Button';

const TONES: Record<Tone, [pill: string, dot: string]> = {
  amber: ['bg-amber-50 text-amber-800', 'bg-amber-500'],
  sky: ['bg-sky-50 text-sky-800', 'bg-sky-500'],
  blue: ['bg-blue-50 text-blue-800', 'bg-blue-600'],
  violet: ['bg-violet-50 text-violet-800', 'bg-violet-500'],
  teal: ['bg-teal-50 text-teal-800', 'bg-teal-500'],
  green: ['bg-green-50 text-green-800', 'bg-green-600'],
  red: ['bg-red-50 text-red-800', 'bg-red-600'],
  gray: ['bg-slate-100 text-slate-600', 'bg-slate-400'],
  slate: ['bg-slate-100 text-slate-800', 'bg-slate-600'],
};

export function Pill({ entry, dot = true }: { entry: readonly [string, Tone]; dot?: boolean }) {
  const [label, tone] = entry;
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium', TONES[tone][0])}>
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', TONES[tone][1])} />}
      {label}
    </span>
  );
}

export function Card({ title, actions, children, className, flush }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={cn('card min-w-0', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export interface Crumb { label: ReactNode; to?: string }

export function PageHeader({ title, subtitle, crumbs, actions }: { title: ReactNode; subtitle?: ReactNode; crumbs?: Crumb[]; actions?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        {crumbs && (
          <nav aria-label="مسار التنقل" className="mb-1 flex items-center gap-1 text-xs text-ink-muted">
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && <ChevronLeft className="h-3 w-3" />}
                {c.to ? <Link to={c.to} className="hover:text-primary">{c.label}</Link> : <span className="text-ink">{c.label}</span>}
              </Fragment>
            ))}
          </nav>
        )}
        <h1 className="text-xl">{title}</h1>
        {subtitle && <p className="mt-1 text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[];
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      {items.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium',
            t.value === value ? 'border-primary text-primary' : 'border-transparent text-ink-muted hover:text-ink',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn('rounded-full px-1.5 py-0.5 font-num text-[11px]', t.value === value ? 'bg-primary-soft' : 'bg-slate-100')}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ meta, onPage }: { meta?: Meta; onPage: (page: number) => void }) {
  if (!meta || meta.total === 0) return null;
  const from = (meta.page - 1) * meta.limit + 1;
  const to = Math.min(meta.page * meta.limit, meta.total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs text-ink-muted">
      <span>عرض <span className="code">{from}–{to}</span> من <span className="code">{meta.total}</span></span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" icon={ChevronRight} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>السابق</Button>
        <span className="code">{meta.page} / {meta.totalPages || 1}</span>
        <Button size="sm" variant="secondary" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
          التالي<ChevronLeft className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export const Loading = ({ label = 'جار التحميل...' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 p-10 text-ink-muted">
    <Loader2 className="h-5 w-5 animate-spin text-primary" />
    {label}
  </div>
);

export const Empty = ({ title, hint, action, icon: Icon = Inbox }: { title: string; hint?: string; action?: ReactNode; icon?: LucideIcon }) => (
  <div className="flex flex-col items-center gap-2 p-10 text-center">
    <span className="rounded-full bg-slate-100 p-3 text-ink-muted"><Icon className="h-6 w-6" /></span>
    <p className="font-medium">{title}</p>
    {hint && <p className="max-w-sm text-xs text-ink-muted">{hint}</p>}
    {action}
  </div>
);

export const ErrorState = ({ error, onRetry }: { error: unknown; onRetry?: () => void }) => (
  <div role="alert" className="flex flex-col items-center gap-2 p-10 text-center">
    <span className="rounded-full bg-danger-soft p-3 text-danger"><TriangleAlert className="h-6 w-6" /></span>
    <p className="font-medium">{errorMessage(error)}</p>
    {onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>إعادة المحاولة</Button>}
  </div>
);

/** Renders the loading and error states of a query, then its content. */
export function Query<T>({ query, children }: {
  query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Loading />;
}

export interface Column<T> { header: string; cell: (row: T) => ReactNode; className?: string }

export function Table<T>({ rows, columns, rowKey, empty }: {
  rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string | number; empty?: ReactNode;
}) {
  if (!rows.length) return <>{empty ?? <Empty title="لا توجد بيانات لعرضها" />}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line bg-canvas text-xs text-ink-muted">
            {columns.map((c) => <th key={c.header} className="whitespace-nowrap px-4 py-2.5 text-start font-medium">{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-line last:border-0 hover:bg-canvas">
              {columns.map((c) => <td key={c.header} className={cn('px-4 py-3 align-middle', c.className)}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Info({ items, columns = 2 }: { items: [string, ReactNode][]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-2 lg:grid-cols-3')}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className="mt-0.5 break-words font-medium">{value === '' || value === null || value === undefined ? '—' : typeof value === 'string' ? <bdi>{value}</bdi> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

const KPI_TONES = {
  blue: 'bg-primary-soft text-primary',
  teal: 'bg-teal-soft text-teal',
  amber: 'bg-warning-soft text-warning',
  red: 'bg-danger-soft text-danger',
  green: 'bg-success-soft text-success',
  gray: 'bg-slate-100 text-slate-600',
};

export function Kpi({ label, value, icon: Icon, tone = 'blue', change, to }: {
  label: string; value: number | string; icon: LucideIcon; tone?: keyof typeof KPI_TONES; change?: number | null; to?: string;
}) {
  const body = (
    <>
      <span className={cn('rounded-xl p-2.5', KPI_TONES[tone])}><Icon className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="text-xs text-ink-muted">{label}</p>
        <p className="mt-0.5 font-num text-2xl font-semibold">{value}</p>
        {change !== undefined && change !== null && (
          <p className={cn('text-xs', change >= 0 ? 'text-success-ink' : 'text-danger-ink')}>
            <span className="code">{change >= 0 ? '▲' : '▼'} {Math.abs(change)}%</span> عن الفترة السابقة
          </p>
        )}
      </div>
    </>
  );
  const className = 'card flex items-start gap-3 p-4';
  return to ? <Link to={to} className={cn(className, 'hover:border-primary/40')}>{body}</Link> : <div className={className}>{body}</div>;
}

export function Stars({ value, onChange, size = 16 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role={onChange ? 'radiogroup' : 'img'} aria-label={`${value} من 5`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = <Star style={{ width: size, height: size }} className={n <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />;
        return onChange ? (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}`} onClick={() => onChange(n)}>{star}</button>
        ) : (
          <span key={n}>{star}</span>
        );
      })}
    </span>
  );
}

/** One bar split into labelled parts, with a legend (identity is never colour alone). */
export function SegmentBar({ parts, showLegend = true }: { parts: { label: string; value: number; color: string }[]; showLegend?: boolean }) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  return (
    <div>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {parts.filter((p) => p.value > 0).map((p) => (
          <span key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      {showLegend && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          {parts.map((p) => (
            <li key={p.label} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
              {p.label} <span className="code font-medium text-ink">{p.value}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
