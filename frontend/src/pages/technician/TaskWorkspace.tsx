import { CheckCheck, Play, Upload } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { Data, Dto, Schema } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { FileDrop, FileList, MEDICAL_ACCEPT } from '@/components/domain/Files';
import { attachmentEntries, ItemsSpec, Notes, OrderCode } from '@/components/domain/order';
import { DesignFiles, DueDate, ProgressHistory } from '@/components/domain/tasks';
import { Button } from '@/components/ui/Button';
import { Card, Info, PageHeader, Pill, Query } from '@/components/ui/Display';
import { Select, Textarea } from '@/components/ui/Field';
import { ReasonModal } from '@/components/ui/ReasonModal';
import { PRIORITY, STAGE, TASK_STATUS } from '@/lib/labels';
import { cn, formatDate } from '@/lib/utils';

const STAGES: Schema['ProductionStage'][] = ['DIGITAL_DESIGN', 'MANUFACTURING', 'FINISHING', 'INTERNAL_QC_READY'];
type Workspace = Data<'/technician/tasks/{taskId}', 'get'>;

function View({ task, specs }: { task: Dto<'Task'>; specs: Workspace['orderSpecs'] }) {
  const { me } = useAuth();
  const permissions = me!.technician?.permissions ?? [];
  const canUpdate = permissions.includes('UPDATE_STAGE');
  const canUpload = permissions.includes('UPLOAD_DESIGN_FILES');
  const running = task.taskStatus === 'IN_PROGRESS';
  const next = STAGES[STAGES.indexOf(task.currentProductionStage) + 1] ?? STAGES[STAGES.length - 1]!;

  const [stage, setStage] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [completing, setCompleting] = useState(false);
  const target = stage || (next !== task.currentProductionStage ? next : '');

  const start = useAction(() => api.post(`/technician/tasks/${task.taskId}/start`), { success: 'بدأت المهمة' });
  const progress = useAction(
    () => api.post(`/technician/tasks/${task.taskId}/progress`, { newStage: target, notes: notes.trim() || undefined }),
    { success: 'حُدثت المرحلة', onSuccess: () => { setStage(''); setNotes(''); } },
  );
  const complete = useAction(
    (text: string) => api.post(`/technician/tasks/${task.taskId}/complete`, { notes: text || undefined }),
    { success: 'اكتملت المهمة', onSuccess: () => setCompleting(false) },
  );
  const upload = useAction(
    () => {
      const body = new FormData();
      files.forEach((f) => body.append('files', f));
      return api.post(`/tasks/${task.taskId}/files`, body);
    },
    { success: 'رُفعت ملفات التصميم', onSuccess: () => setFiles([]) },
  );

  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{task.title}<Pill entry={TASK_STATUS[task.taskStatus]} /></span>}
        crumbs={[{ label: 'مهامي', to: '/technician' }, { label: <span className="code">#{task.taskId}</span> }]}
        actions={
          <>
            {task.taskStatus === 'PENDING' && canUpdate && <Button icon={Play} loading={start.isPending} onClick={() => start.mutate()}>بدء المهمة</Button>}
            {running && canUpdate && <Button variant="teal" icon={CheckCheck} onClick={() => setCompleting(true)}>إكمال المهمة</Button>}
          </>
        }
      />
      <ol className="card mb-4 grid grid-cols-2 gap-2 p-3 sm:grid-cols-4">
        {STAGES.map((s, i) => {
          const reached = STAGES.indexOf(task.currentProductionStage) >= i;
          return (
            <li key={s} className={cn('rounded-lg border-t-4 px-2 py-1.5 text-center text-xs font-medium', reached ? 'border-teal bg-teal-soft text-teal' : 'border-line text-ink-muted')}>
              {STAGE[s]}
            </li>
          );
        })}
      </ol>
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          <Card title="مواصفات الحالة"><ItemsSpec items={specs.items as Dto<'ProsthesisItem'>[]} instructions={specs.generalInstructions} /></Card>
          <Card title="ملفات الحالة (معاينة ثلاثية الأبعاد وتنزيل)"><FileList files={attachmentEntries(specs.attachments as Dto<'OrderAttachment'>[])} /></Card>
          <Card title="ملفات التصميم">
            <div className="space-y-3">
              <DesignFiles files={task.designFiles} />
              {running && canUpload && (
                <>
                  <FileDrop label="رفع ملفات التصميم" accept={MEDICAL_ACCEPT} maxMB={100} files={files} onChange={setFiles} />
                  {files.length > 0 && <Button icon={Upload} loading={upload.isPending} onClick={() => upload.mutate()}>رفع</Button>}
                  <p className="text-xs text-ink-muted">رفع الملفات لا يُكمل المهمة تلقائياً.</p>
                </>
              )}
            </div>
          </Card>
          <Card title="ملاحظات الطلب"><Notes orderId={task.orderId} notes={specs.notes as Dto<'OrderNote'>[]} /></Card>
        </div>
        <div className="space-y-4">
          <Card title="المهمة">
            <Info columns={1} items={[
              ['الطلب', <OrderCode id={task.orderId} />],
              ['رمز الحالة', <span className="code">{specs.patientCode}</span>],
              ['الأولوية', <Pill entry={PRIORITY[task.priority]} />],
              ['الاستحقاق', <DueDate task={task} />],
              ['تاريخ الإسناد', formatDate(task.assignedAt)],
              ['الوصف', task.description],
            ]} />
          </Card>
          {running && canUpdate && (
            <Card title="تحديث مرحلة الإنتاج">
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); progress.mutate(); }}>
                <Select label="المرحلة الجديدة" placeholder="اختر المرحلة" value={target} onChange={(e) => setStage(e.target.value)} options={STAGES.filter((s) => s !== task.currentProductionStage).map((s) => ({ value: s, label: STAGE[s] }))} />
                <Textarea label="ملاحظة" value={notes} onChange={(e) => setNotes(e.target.value)} />
                <Button type="submit" loading={progress.isPending} disabled={!target}>حفظ المرحلة</Button>
              </form>
            </Card>
          )}
          <Card title="سجل التقدم"><ProgressHistory task={task} /></Card>
        </div>
      </div>
      <ReasonModal open={completing} onClose={() => setCompleting(false)} title="إكمال المهمة" label="ملاحظات ختامية (اختياري)" confirmLabel="تأكيد الإكمال" loading={complete.isPending} onConfirm={(t) => complete.mutate(t)}>
        <p>إكمال مهمتك لا يُنهي الطلب؛ يتابع مدير المخبر تدقيق الجودة والتسليم.</p>
      </ReasonModal>
    </>
  );
}

export default function TaskWorkspace() {
  const { id } = useParams();
  const query = useApi<Workspace>(`/technician/tasks/${id}`);
  return <Query query={query}>{(data) => <View key={id} task={data.task as Dto<'Task'>} specs={data.orderSpecs} />}</Query>;
}
