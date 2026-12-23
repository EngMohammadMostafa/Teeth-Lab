import { useState } from 'react';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

export function useLaboratories(enabled = true) {
  return usePage<Dto<'LaboratoryProfile'>>('/laboratories', { limit: 100 }, { enabled });
}

export const labOptions = (labs: Dto<'LaboratoryProfile'>[] = []) =>
  labs.map((l) => ({
    value: l.laboratoryId,
    label: `${l.laboratoryName} — ${l.address}${l.ratingSummary.totalRatings ? ` (★ ${l.ratingSummary.overallAverage})` : ''}`,
  }));

export function SendDirectModal({ open, onClose, onSend, loading }: {
  open: boolean; onClose: () => void; onSend: (laboratoryId: number) => void; loading?: boolean;
}) {
  const [labId, setLabId] = useState('');
  const labs = useLaboratories(open);
  return (
    <Modal open={open} onClose={onClose} title="إرسال الطلب مباشرة إلى مخبر" footer={
      <>
        <Button variant="secondary" onClick={onClose}>تراجع</Button>
        <Button loading={loading} disabled={!labId} onClick={() => onSend(Number(labId))}>إرسال</Button>
      </>
    }>
      <Select label="المخبر" placeholder={labs.isPending ? 'جار التحميل...' : 'اختر مخبراً'} value={labId} onChange={(e) => setLabId(e.target.value)} options={labOptions(labs.data?.data)} />
    </Modal>
  );
}
