import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Card, PageHeader, Pill, Query, Table } from '@/components/ui/Display';
import { Input, SearchInput, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

type Type = Dto<'ProsthesisType'>;

function TypeForm({ type, onClose }: { type: Type | 'new'; onClose: () => void }) {
  const editing = type !== 'new';
  const [name, setName] = useState(editing ? type.name : '');
  const [description, setDescription] = useState(editing ? type.description : '');
  const save = useAction(
    () => {
      const body = { name: name.trim(), description: description.trim() };
      return editing ? api.put(`/admin/prosthesis-types/${type.prosthesisTypeId}`, body) : api.post('/admin/prosthesis-types', body);
    },
    { success: 'تم الحفظ', onSuccess: onClose },
  );
  return (
    <Modal open onClose={onClose} title={editing ? 'تعديل نوع التعويض' : 'إضافة نوع تعويض'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Input required label="الاسم" dir="ltr" minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
        <Textarea required label="الوصف" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>تراجع</Button>
          <Button type="submit" loading={save.isPending} disabled={name.trim().length < 2 || !description.trim()}>حفظ</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function ProsthesisTypes() {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Type | 'new' | null>(null);
  const list = useApi<Type[]>('/prosthesis-types', { includeInactive: true, search });
  const toggle = useAction(
    (t: Type) => api.patch(`/admin/prosthesis-types/${t.prosthesisTypeId}/${t.isActive ? 'deactivate' : 'activate'}`),
    { success: 'تم تحديث الحالة' },
  );
  return (
    <>
      <PageHeader title="أنواع التعويضات السنية" subtitle="القائمة الموحدة التي يختار منها الأطباء والمخابر" actions={<Button icon={Plus} onClick={() => setEditing('new')}>إضافة نوع</Button>} />
      <Card flush>
        <div className="flex border-b border-line p-3"><SearchInput value={search} onChange={setSearch} /></div>
        <Query query={list}>
          {(types) => (
            <Table
              rows={types}
              rowKey={(t) => t.prosthesisTypeId}
              columns={[
                { header: 'الاسم', cell: (t) => <span dir="ltr" className="font-medium">{t.name}</span> },
                { header: 'الوصف', cell: (t) => <span className="text-ink-muted">{t.description}</span> },
                { header: 'الحالة', cell: (t) => <Pill entry={t.isActive ? ['فعال', 'green'] : ['معطل', 'gray']} /> },
                {
                  header: '',
                  cell: (t) => (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(t)}>تعديل</Button>
                      <Button size="sm" variant={t.isActive ? 'danger-outline' : 'secondary'} onClick={() => toggle.mutate(t)}>{t.isActive ? 'تعطيل' : 'تفعيل'}</Button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Query>
      </Card>
      {editing && <TypeForm type={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
