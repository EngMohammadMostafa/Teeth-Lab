import { useState } from 'react';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { ChangePasswordCard } from '@/components/domain/ChangePasswordCard';
import { hoursError, toHours, WorkingHoursEditor } from '@/components/domain/WorkingHoursEditor';
import { Button } from '@/components/ui/Button';
import { Card, Info, PageHeader, Query } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';

function Editor({ profile }: { profile: Dto<'DentistProfile'> }) {
  const [phone, setPhone] = useState(profile.phone);
  const [clinicLocation, setLocation] = useState(profile.clinicLocation);
  const [hours, setHours] = useState(toHours(profile.workingHours));
  const save = useAction(() => api.patch('/dentist/profile', { phone, clinicLocation, workingHours: hours }), { success: 'حُفظت التغييرات' });
  return (
    <Card title="بيانات العيادة">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!hoursError(hours)) save.mutate(); }}>
        <Input label="رقم الهاتف" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Input label="عنوان العيادة" value={clinicLocation} onChange={(e) => setLocation(e.target.value)} />
        <WorkingHoursEditor value={hours} onChange={setHours} error={hoursError(hours)} />
        <Button type="submit" loading={save.isPending}>حفظ</Button>
      </form>
    </Card>
  );
}

export default function DentistSettings() {
  const profile = useApi<Dto<'DentistProfile'>>('/dentist/profile');
  return (
    <>
      <PageHeader title="الإعدادات" />
      <Query query={profile}>
        {(p) => (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <Card title="البيانات المهنية الموثقة (للقراءة فقط)">
                <Info items={[['الاسم', p.fullName], ['البريد الإلكتروني', <span dir="ltr">{p.email}</span>], ['الاختصاص', p.specialization], ['اسم العيادة', p.clinicName]]} />
              </Card>
              <ChangePasswordCard />
            </div>
            <Editor profile={p} />
          </div>
        )}
      </Query>
    </>
  );
}
