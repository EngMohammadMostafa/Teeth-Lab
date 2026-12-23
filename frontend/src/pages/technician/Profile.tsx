import { useState } from 'react';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { ChangePasswordCard } from '@/components/domain/ChangePasswordCard';
import { Button } from '@/components/ui/Button';
import { Card, Info, PageHeader, Query } from '@/components/ui/Display';
import { Input } from '@/components/ui/Field';
import { PERMISSION, ROLE } from '@/lib/labels';

function Editor({ profile }: { profile: Dto<'TechnicianProfile'> }) {
  const { reload } = useAuth();
  const [fullName, setName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const save = useAction(() => api.patch('/technician/profile', { fullName, phone }), { success: 'حُفظت التغييرات', onSuccess: () => void reload() });
  return (
    <Card title="تعديل البيانات">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Input label="الاسم الكامل" value={fullName} onChange={(e) => setName(e.target.value)} />
        <Input label="رقم الهاتف" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button type="submit" loading={save.isPending}>حفظ</Button>
      </form>
    </Card>
  );
}

export default function TechnicianProfilePage() {
  const profile = useApi<Dto<'TechnicianProfile'>>('/technician/profile');
  return (
    <>
      <PageHeader title="ملفي الشخصي" />
      <Query query={profile}>
        {(p) => (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <Card title="بيانات العمل (للقراءة فقط)">
                <Info items={[
                  ['الدور', ROLE.TECHNICIAN], ['المخبر', p.laboratoryName], ['الاختصاص', p.specialization],
                  ['البريد الإلكتروني', <span dir="ltr">{p.email}</span>], ['الصلاحيات', p.permissions.map((x) => PERMISSION[x] ?? x).join('، ')],
                ]} />
              </Card>
              <Editor profile={p} />
            </div>
            <ChangePasswordCard />
          </div>
        )}
      </Query>
    </>
  );
}
