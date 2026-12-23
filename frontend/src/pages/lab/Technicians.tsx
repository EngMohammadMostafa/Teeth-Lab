import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Data, Dto } from '@/api/types';
import { TasksTable } from '@/components/domain/tasks';
import { Button } from '@/components/ui/Button';
import { Card, Empty, Info, PageHeader, Pill, Query, Table } from '@/components/ui/Display';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { ACCOUNT_STATUS, PERMISSION } from '@/lib/labels';

type Tech = Dto<'TechnicianProfile'>;

function Permissions({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[13px] font-medium">الصلاحيات</legend>
      {Object.entries(PERMISSION).map(([key, label]) => (
        <Checkbox key={key} className="flex" label={label} checked={value.includes(key)} onChange={(e) => onChange(e.target.checked ? [...value, key] : value.filter((p) => p !== key))} />
      ))}
    </fieldset>
  );
}

function TechnicianForm({ tech, onClose }: { tech: Tech | 'new'; onClose: () => void }) {
  const editing = tech !== 'new';
  const [values, setValues] = useState({ fullName: '', email: '', phone: '', password: '', specialization: editing ? tech.specialization : '' });
  const [permissions, setPermissions] = useState<string[]>(editing ? tech.permissions : Object.keys(PERMISSION));
  const set = (patch: Partial<typeof values>) => setValues({ ...values, ...patch });
  const save = useAction(
    () => editing
      ? api.patch(`/lab/technicians/${tech.technicianId}`, { specialization: values.specialization, permissions })
      : api.post('/lab/technicians', { ...values, permissions }),
    { success: editing ? 'حُفظت التغييرات' : 'أُنشئ حساب الفني', onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={editing ? `تعديل ${tech.fullName}` : 'حساب فني جديد'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {!editing && (
          <>
            <Input required label="الاسم الكامل" minLength={3} value={values.fullName} onChange={(e) => set({ fullName: e.target.value })} />
            <Input required type="email" dir="ltr" label="البريد الإلكتروني" value={values.email} onChange={(e) => set({ email: e.target.value })} />
            <Input required type="tel" dir="ltr" label="رقم الهاتف" value={values.phone} onChange={(e) => set({ phone: e.target.value })} />
            <Input required type="password" dir="ltr" label="كلمة مرور مؤقتة" minLength={8} autoComplete="new-password" value={values.password} onChange={(e) => set({ password: e.target.value })} />
          </>
        )}
        <Input required label="الاختصاص" minLength={2} value={values.specialization} onChange={(e) => set({ specialization: e.target.value })} />
        <Permissions value={permissions} onChange={setPermissions} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>تراجع</Button>
          <Button type="submit" loading={save.isPending} disabled={!permissions.length}>حفظ</Button>
        </div>
      </form>
    </Modal>
  );
}

function useStatusActions(tech: Tech | null, onDone: () => void) {
  const deactivate = useAction(
    (body: { reason: string; reassignActiveTasksToTechnicianId?: number }) => api.patch(`/lab/technicians/${tech!.technicianId}/deactivate`, body),
    { success: 'عُطل حساب الفني', onSuccess: onDone },
  );
  const reactivate = useAction((id: number) => api.patch(`/lab/technicians/${id}/reactivate`), { success: 'أعيد تفعيل الحساب' });
  return { deactivate, reactivate };
}

function DeactivateModal({ tech, all, onClose }: { tech: Tech; all: Tech[]; onClose: () => void }) {
  const [heir, setHeir] = useState('');
  const { deactivate } = useStatusActions(tech, onClose);
  return (
    <ReasonModal open onClose={onClose} title={`تعطيل ${tech.fullName}`} label="سبب التعطيل" confirmLabel="تعطيل" minLength={3} danger loading={deactivate.isPending}
      onConfirm={(reason) => deactivate.mutate({ reason, reassignActiveTasksToTechnicianId: heir ? Number(heir) : undefined })}>
      <Select label="إعادة إسناد المهام المفتوحة إلى (اختياري)" placeholder="دون إعادة إسناد" value={heir} onChange={(e) => setHeir(e.target.value)}
        options={all.filter((t) => t.technicianId !== tech.technicianId && t.accountStatus === 'ACTIVE').map((t) => ({ value: t.technicianId, label: `${t.fullName} — ${t.specialization}` }))} />
    </ReasonModal>
  );
}

export default function Technicians() {
  const [status, setStatus] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [editing, setEditing] = useState<Tech | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<Tech | null>(null);
  const list = useApi<Tech[]>('/lab/technicians', { accountStatus: status, specialization });
  const all = useApi<Tech[]>('/lab/technicians');
  const load = useApi<Data<'/lab/dashboard/productivity', 'get'>>('/lab/dashboard/productivity');
  const { reactivate } = useStatusActions(null, () => {});
  const openTasks = (id: number) => {
    const w = load.data?.techniciansWorkload.find((t) => t.technicianId === id);
    return w ? w.pendingTasksCount + w.inProgressTasksCount : 0;
  };
  return (
    <>
      <PageHeader title="فنيو المخبر" actions={<Button icon={Plus} onClick={() => setEditing('new')}>إضافة فني</Button>} />
      <Card flush>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <input className="control w-60" aria-label="الاختصاص" placeholder="بحث بالاختصاص" value={specialization} onChange={(e) => setSpecialization(e.target.value)} />
          <div className="w-40"><Select aria-label="الحالة" placeholder="كل الحالات" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'ACTIVE', label: 'نشط' }, { value: 'INACTIVE', label: 'معطل' }]} /></div>
        </div>
        <Query query={list}>
          {(rows) => (
            <Table
              rows={rows}
              rowKey={(t) => t.technicianId}
              empty={<Empty title="لا يوجد فنيون" />}
              columns={[
                { header: 'الفني', cell: (t) => <><Link className="font-medium text-primary hover:underline" to={`/lab/technicians/${t.technicianId}`}>{t.fullName}</Link><p dir="ltr" className="text-end text-xs text-ink-muted">{t.email}</p></> },
                { header: 'الاختصاص', cell: (t) => t.specialization },
                { header: 'الصلاحيات', cell: (t) => <span className="text-xs">{t.permissions.map((p) => PERMISSION[p] ?? p).join('، ')}</span> },
                { header: 'مهام مفتوحة', cell: (t) => <span className="code">{openTasks(t.technicianId)}</span> },
                { header: 'الحالة', cell: (t) => <Pill entry={ACCOUNT_STATUS[t.accountStatus]} /> },
                {
                  header: '',
                  cell: (t) => (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(t)}>تعديل</Button>
                      {t.accountStatus === 'ACTIVE'
                        ? <Button size="sm" variant="danger-outline" onClick={() => setDeactivating(t)}>تعطيل</Button>
                        : <Button size="sm" variant="secondary" onClick={() => reactivate.mutate(t.technicianId)}>تفعيل</Button>}
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Query>
      </Card>
      {editing && <TechnicianForm tech={editing} onClose={() => setEditing(null)} />}
      {deactivating && <DeactivateModal tech={deactivating} all={all.data ?? []} onClose={() => setDeactivating(null)} />}
    </>
  );
}

export function TechnicianDetail() {
  const { id } = useParams();
  const query = useApi<Data<'/lab/technicians/{technicianId}', 'get'>>(`/lab/technicians/${id}`);
  return (
    <Query query={query}>
      {(data) => {
        const tech = data.technician as Tech;
        const tasks = data.assignedTasks as Dto<'Task'>[];
        return (
          <>
            <PageHeader title={tech.fullName} subtitle={tech.specialization} crumbs={[{ label: 'الفنيون', to: '/lab/technicians' }, { label: tech.fullName }]} />
            <div className="space-y-4">
              <Card title="بيانات الفني">
                <Info columns={3} items={[
                  ['البريد', <span dir="ltr">{tech.email}</span>], ['الهاتف', <span className="code">{tech.phone}</span>], ['الحالة', <Pill entry={ACCOUNT_STATUS[tech.accountStatus]} />],
                  ['الصلاحيات', tech.permissions.map((p) => PERMISSION[p] ?? p).join('، ')],
                ]} />
              </Card>
              <Card title="المهام المسندة" flush>
                <TasksTable tasks={tasks} to={(t) => `/lab/orders/${t.orderId}`} empty={<Empty title="لا توجد مهام مسندة" />} />
              </Card>
            </div>
          </>
        );
      }}
    </Query>
  );
}
