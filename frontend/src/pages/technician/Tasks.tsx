import { useState } from 'react';
import { usePage } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { TasksTable } from '@/components/domain/tasks';
import { Card, Empty, PageHeader, Pagination, Query, Tabs } from '@/components/ui/Display';
import { Select } from '@/components/ui/Field';
import { options, PRIORITY } from '@/lib/labels';

export default function TechnicianTasks() {
  const [taskStatus, setStatus] = useState<'' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED'>('');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const list = usePage<Dto<'Task'>>('/technician/tasks', { page, taskStatus, priority });
  return (
    <>
      <PageHeader title="مهامي" subtitle="المهام المسندة إليك فقط" />
      <Card flush>
        <div className="px-3">
          <Tabs value={taskStatus} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ value: '', label: 'الكل' }, { value: 'PENDING', label: 'بانتظار البدء' }, { value: 'IN_PROGRESS', label: 'قيد التنفيذ' }, { value: 'COMPLETED', label: 'مكتملة' }]} />
        </div>
        <div className="flex border-b border-line p-3">
          <div className="w-48"><Select aria-label="الأولوية" placeholder="كل الأولويات" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }} options={options(PRIORITY)} /></div>
        </div>
        <Query query={list}>
          {({ data, meta }) => (
            <>
              <TasksTable tasks={data} to={(t) => `/technician/tasks/${t.taskId}`} empty={<Empty title="لا توجد مهام" />} />
              <Pagination meta={meta} onPage={setPage} />
            </>
          )}
        </Query>
      </Card>
    </>
  );
}
