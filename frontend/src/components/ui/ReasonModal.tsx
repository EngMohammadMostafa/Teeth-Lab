import { useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Textarea } from './Field';
import { Modal } from './Modal';

/** Confirmation that collects a reason (mandatory when minLength > 0). */
export function ReasonModal({ open, onClose, onConfirm, title, label = 'السبب', confirmLabel, minLength = 0, loading, danger, children }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void; title: string; label?: string;
  confirmLabel: string; minLength?: number; loading?: boolean; danger?: boolean; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const invalid = reason.trim().length < minLength;
  const close = () => { setReason(''); setTouched(false); onClose(); };
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={close}>تراجع</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={loading}
            onClick={() => (invalid ? setTouched(true) : onConfirm(reason.trim()))}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <Textarea
          label={label}
          required={minLength > 0}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={touched && invalid ? `اكتب ${minLength} محارف على الأقل` : undefined}
        />
      </div>
    </Modal>
  );
}
