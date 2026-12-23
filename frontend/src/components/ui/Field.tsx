import { Search } from 'lucide-react';
import {
  forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { cn } from '@/lib/utils';

interface FieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
}

function Wrap({ id, label, hint, error, required, children }: FieldProps & { id: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-[13px] font-medium text-ink">
          {label}
          {required && <span className="ms-0.5 text-danger">*</span>}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-danger" role="alert">{error}</p> : hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, FieldProps & InputHTMLAttributes<HTMLInputElement> & { icon?: ReactNode }>(
  ({ label, hint, error, icon, className, ...rest }, ref) => {
    const id = useId();
    return (
      <Wrap id={id} label={label} hint={hint} error={error} required={rest.required}>
        <div className="relative">
          {icon && <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-ink-muted">{icon}</span>}
          <input
            ref={ref}
            id={id}
            aria-invalid={Boolean(error)}
            className={cn('control', icon ? 'ps-9' : '', error && 'control-error', className)}
            {...rest}
          />
        </div>
      </Wrap>
    );
  },
);

export const Select = forwardRef<
  HTMLSelectElement,
  FieldProps & SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string | number; label: string }[]; placeholder?: string }
>(({ label, hint, error, options, placeholder, className, ...rest }, ref) => {
  const id = useId();
  return (
    <Wrap id={id} label={label} hint={hint} error={error} required={rest.required}>
      <select ref={ref} id={id} aria-invalid={Boolean(error)} className={cn('control', error && 'control-error', className)} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </Wrap>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ label, hint, error, className, rows = 3, ...rest }, ref) => {
    const id = useId();
    return (
      <Wrap id={id} label={label} hint={hint} error={error} required={rest.required}>
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          aria-invalid={Boolean(error)}
          className={cn('control h-auto py-2', error && 'control-error', className)}
          {...rest}
        />
      </Wrap>
    );
  },
);

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }>(
  ({ label, type = 'checkbox', className, ...rest }, ref) => (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-sm', className)}>
      <input ref={ref} type={type} className="h-4 w-4 accent-primary" {...rest} />
      {label}
    </label>
  ),
);

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm">
      <span className={cn('flex h-5 w-9 items-center rounded-full p-0.5 transition-colors', checked ? 'justify-end bg-primary' : 'justify-start bg-slate-300')}>
        <span className="h-4 w-4 rounded-full bg-white shadow" />
      </span>
      {label}
    </button>
  );
}

export function SearchInput({ value, onChange, placeholder = 'بحث...' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative min-w-[220px] flex-1">
      <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-ink-muted" />
      <input className="control ps-9" type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
