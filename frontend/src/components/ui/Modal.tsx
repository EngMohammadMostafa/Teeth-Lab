import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './Button';

/** Native <dialog>: focus trapping and Escape come from the browser. */
export function Modal({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={cn('max-h-[92vh] w-[92vw] rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop backdrop:bg-slate-900/40', wide ? 'max-w-4xl' : 'max-w-lg')}
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
        <h2 id={id} className="min-w-0 truncate text-base">{title}</h2>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="إغلاق"><X className="h-4 w-4" /></Button>
      </header>
      <div className="p-4">{children}</div>
      {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
    </dialog>
  );
}
