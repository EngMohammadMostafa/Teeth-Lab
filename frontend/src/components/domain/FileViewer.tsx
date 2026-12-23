import { Download } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { downloadFile, fetchFile } from '@/api/client';
import { errorMessage } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/Display';
import { Modal } from '@/components/ui/Modal';

const ModelViewer = lazy(() => import('./ModelViewer'));

/** A file already on the server (url) or one chosen but not yet uploaded (file). */
export interface ViewerSource { name: string; url?: string; downloadUrl?: string; file?: File }

export const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const isModel = (name: string) => ['stl', 'obj', 'ply'].includes(extensionOf(name));
const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export function FileViewer({ source, onClose }: { source: ViewerSource | null; onClose: () => void }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [href, setHref] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setBlob(null);
    setHref('');
    setError('');
    if (!source) return;
    let cancelled = false;
    let created = '';
    const load = source.file ? Promise.resolve<Blob>(source.file) : fetchFile(source.url!);
    load
      .then((data) => {
        if (cancelled) return;
        const type = MIME[extensionOf(source.name)];
        const typed = type ? new Blob([data], { type }) : data;
        created = URL.createObjectURL(typed);
        setBlob(typed);
        setHref(created);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [source]);

  if (!source) return null;
  const extension = extensionOf(source.name);
  const download = () => {
    if (source.file) Object.assign(document.createElement('a'), { href, download: source.name }).click();
    else void downloadFile(source.downloadUrl ?? source.url!, source.name);
  };
  return (
    <Modal open wide onClose={onClose} title={<span className="code">{source.name}</span>} footer={<Button variant="secondary" icon={Download} onClick={download} disabled={!href}>تنزيل</Button>}>
      {error ? (
        <p className="p-10 text-center text-danger">{error}</p>
      ) : !blob ? (
        <Loading />
      ) : isModel(source.name) ? (
        <Suspense fallback={<Loading />}><ModelViewer blob={blob} extension={extension} /></Suspense>
      ) : ['png', 'jpg', 'jpeg'].includes(extension) ? (
        <img src={href} alt={source.name} className="mx-auto max-h-[65vh] rounded-xl" />
      ) : extension === 'pdf' ? (
        <iframe src={href} title={source.name} className="h-[65vh] w-full rounded-xl border border-line" />
      ) : (
        <p className="p-10 text-center text-ink-muted">لا تتوفر معاينة لهذه الصيغة، يمكنك تنزيل الملف.</p>
      )}
    </Modal>
  );
}
