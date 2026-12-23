import { Box, Download, Eye, FileText, Image, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { downloadFile } from '@/api/client';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { formatSize } from '@/lib/utils';
import { extensionOf, FileViewer, isModel, type ViewerSource } from './FileViewer';

const iconOf = (name: string) => (isModel(name) ? Box : ['png', 'jpg', 'jpeg'].includes(extensionOf(name)) ? Image : FileText);

export interface FileEntry {
  key: string | number;
  name: string;
  size?: number;
  note?: string;
  previewUrl?: string;
  downloadUrl?: string;
  file?: File;
}

export function FileList({ files, onRemove, empty = 'لا توجد ملفات' }: { files: FileEntry[]; onRemove?: (f: FileEntry) => void; empty?: string }) {
  const [open, setOpen] = useState<ViewerSource | null>(null);
  const toast = useToast();
  if (!files.length) return <p className="text-xs text-ink-muted">{empty}</p>;
  return (
    <>
      <ul className="grid gap-2 sm:grid-cols-2">
        {files.map((f) => {
          const Icon = iconOf(f.name);
          return (
            <li key={f.key} className="flex items-center gap-2 rounded-xl border border-line p-2">
              <span className="rounded-lg bg-primary-soft p-2 text-primary"><Icon className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span dir="ltr" className="block truncate text-start font-num text-xs font-medium" title={f.name}>{f.name}</span>
                <span className="block text-[11px] text-ink-muted">{[f.size !== undefined && formatSize(f.size), f.note].filter(Boolean).join(' · ')}</span>
              </span>
              <Button variant="ghost" size="sm" aria-label={`معاينة ${f.name}`} onClick={() => setOpen({ name: f.name, url: f.previewUrl ?? f.downloadUrl, downloadUrl: f.downloadUrl, file: f.file })}>
                <Eye className="h-4 w-4" />
              </Button>
              {f.downloadUrl && (
                <Button variant="ghost" size="sm" aria-label={`تنزيل ${f.name}`} onClick={() => downloadFile(f.downloadUrl!, f.name).catch((e) => toast(errorMessage(e), 'error'))}>
                  <Download className="h-4 w-4" />
                </Button>
              )}
              {onRemove && (
                <Button variant="ghost" size="sm" aria-label={`إزالة ${f.name}`} onClick={() => onRemove(f)}><Trash2 className="h-4 w-4 text-danger" /></Button>
              )}
            </li>
          );
        })}
      </ul>
      <FileViewer source={open} onClose={() => setOpen(null)} />
    </>
  );
}

export const MEDICAL_ACCEPT = '.stl,.obj,.ply,.jpg,.jpeg,.png,.pdf,.dcm';
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png';

/** File picker that validates type and size before anything is sent. */
export function FileDrop({ files, onChange, accept, maxMB, label, hint, multiple = true }: {
  files: File[]; onChange: (files: File[]) => void; accept: string; maxMB: number; label: string; hint?: string; multiple?: boolean;
}) {
  const [problem, setProblem] = useState('');
  const add = (list: FileList | null) => {
    const allowed = accept.split(',');
    const chosen = Array.from(list ?? []);
    const bad = chosen.filter((f) => !allowed.includes(`.${extensionOf(f.name)}`) || f.size > maxMB * 1024 * 1024);
    setProblem(bad.length ? `ملفات مرفوضة (صيغة غير مسموحة أو أكبر من ${maxMB}MB): ${bad.map((f) => f.name).join('، ')}` : '');
    const good = chosen.filter((f) => !bad.includes(f));
    if (good.length) onChange(multiple ? [...files, ...good] : good.slice(0, 1));
  };
  return (
    <div className="space-y-2">
      <label
        className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-canvas p-4 text-center hover:border-primary focus-within:border-primary"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
      >
        <Upload className="h-5 w-5 text-primary" />
        <span className="font-medium">{label}</span>
        <span className="text-xs text-ink-muted">{hint ?? `${accept.replaceAll(',', ' ')} — حتى ${maxMB}MB`}</span>
        <input type="file" className="sr-only" accept={accept} multiple={multiple} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>
      {problem && <p className="text-xs text-danger" role="alert">{problem}</p>}
      {files.length > 0 && (
        <FileList
          files={files.map((file, i) => ({ key: i, name: file.name, size: file.size, file }))}
          onRemove={(entry) => onChange(files.filter((_, i) => i !== entry.key))}
        />
      )}
    </div>
  );
}
