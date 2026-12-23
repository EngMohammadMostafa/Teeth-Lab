import { useState } from 'react';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { ChangePasswordCard } from '@/components/domain/ChangePasswordCard';
import { TypeSelector } from '@/components/domain/TypeSelector';
import { hoursError, toHours, WorkingHoursEditor } from '@/components/domain/WorkingHoursEditor';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, Query } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';

function Editor({ lab }: { lab: Dto<'LaboratoryProfile'> }) {
  const { reload } = useAuth();
  const [values, setValues] = useState({ laboratoryName: lab.laboratoryName, address: lab.address, contactInfo: lab.contactInfo });
  const [hours, setHours] = useState(toHours(lab.workingHours));
  const [typeIds, setTypeIds] = useState(lab.prosthesisTypes.filter((t) => t.isActive).map((t) => t.prosthesisTypeId));
  const set = (patch: Partial<typeof values>) => setValues({ ...values, ...patch });
  const save = useAction(
    () => api.patch('/lab/settings', { ...values, workingHours: hours, prosthesisTypeIds: typeIds }),
    { success: 'حُفظت التغييرات', onSuccess: () => void reload() },
  );
  return (
    <Card title="بيانات المخبر">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!hoursError(hours)) save.mutate(); }}>
        <Input label="اسم المخبر" value={values.laboratoryName} onChange={(e) => set({ laboratoryName: e.target.value })} />
        <Input label="العنوان" value={values.address} onChange={(e) => set({ address: e.target.value })} />
        <Input dir="auto" label="معلومات التواصل" value={values.contactInfo} onChange={(e) => set({ contactInfo: e.target.value })} />
        <TypeSelector value={typeIds} onChange={setTypeIds} error={!typeIds.length ? 'اختر نوعاً واحداً على الأقل' : undefined} />
        <WorkingHoursEditor value={hours} onChange={setHours} error={hoursError(hours)} />
        <Button type="submit" loading={save.isPending} disabled={!typeIds.length}>حفظ</Button>
      </form>
    </Card>
  );
}

export default function LabSettings() {
  const lab = useApi<Dto<'LaboratoryProfile'>>('/lab/settings');
  return (
    <>
      <PageHeader title="إعدادات المخبر" />
      <Query query={lab}>
        {(data) => (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Editor lab={data} />
            <ChangePasswordCard />
          </div>
        )}
      </Query>
    </>
  );
}
