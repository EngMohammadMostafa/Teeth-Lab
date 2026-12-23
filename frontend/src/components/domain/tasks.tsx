/** Task views shared by the laboratory manager and the technician. */
import { ArrowLeft } from 'lucide-react';
import type { Dto } from '@/api/types';
import { Pill, Table } from '@/components/ui/Display';
import { PRIORITY, STAGE, TASK_STATUS } from '@/lib/labels';
import { formatDate, formatDateTime } from '@/lib/utils';
import { FileList } from './Files';
import { OrderCode } from './order';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export const isLate = (t: Dto<'Task'>) => t.taskStatus !== 'COMPLETED' && new Date(t.dueDate) < new Date();

export const taskFileEntries = (files: Dto<'TaskFile'>[]) =>
  files.map((f) => ({
    key: f.taskFileId,
    name: f.fileName,
    size: f.fileSize,
    note: `${f.technicianName} · ${formatDateTime(f.uploadedAt)}`,
    downloadUrl: f.downloadUrl,
  }));

export const DueDate = ({ task }: { task: Dto<'Task'> }) => (
  <span className={isLate(task) ? 'font-medium text-danger' : undefined}>{formatDate(task.dueDate)}{isLate(task) && ' (متأخرة)'}</span>
);

export function TasksTable({ tasks, to, empty }: { tasks: Dto<'Task'>[]; to: (t: Dto<'Task'>) => string; empty?: ReactNode }) {
  return (
    <Table
      rows={tasks}
      rowKey={(t) => t.taskId}
      empty={empty}
      columns={[
        { header: 'المهمة', cell: (t) => <Link to={to(t)} className="font-medium text-primary hover:underline"><span className="code">#{t.taskId}</span> {t.title}</Link> },
        { header: 'الطلب', cell: (t) => <OrderCode id={t.orderId} /> },
        { header: 'النوع', cell: (t) => <span className="line-clamp-2 max-w-[220px]">{t.prosthesisSummary}</span> },
        { header: 'أُسندت', cell: (t) => formatDate(t.assignedAt) },
        { header: 'الاستحقاق', cell: (t) => <DueDate task={t} /> },
        { header: 'الأولوية', cell: (t) => <Pill entry={PRIORITY[t.priority]} dot={false} /> },
        { header: 'المرحلة', cell: (t) => STAGE[t.currentProductionStage] },
        { header: 'الحالة', cell: (t) => <Pill entry={TASK_STATUS[t.taskStatus]} /> },
      ]}
    />
  );
}

export function ProgressHistory({ task }: { task: Dto<'Task'> }) {
  if (!task.progressHistory.length) return <p className="text-xs text-ink-muted">لم يُسجل أي تقدم بعد</p>;
  return (
    <ol className="space-y-2">
      {task.progressHistory.map((p) => (
        <li key={p.progressId} className="rounded-xl border border-line p-2.5">
          <p className="flex flex-wrap items-center gap-1.5 font-medium">
            {STAGE[p.previousStage]}<ArrowLeft className="h-3.5 w-3.5 text-ink-muted" />{STAGE[p.newStage]}
          </p>
          <p className="text-xs text-ink-muted">{p.technicianName} · {formatDateTime(p.updatedAt)}</p>
          {p.notes && <p className="mt-1 text-xs">{p.notes}</p>}
        </li>
      ))}
    </ol>
  );
}

export const DesignFiles = ({ files }: { files: Dto<'TaskFile'>[] }) => <FileList files={taskFileEntries(files)} empty="لم تُرفع ملفات تصميم بعد" />;
