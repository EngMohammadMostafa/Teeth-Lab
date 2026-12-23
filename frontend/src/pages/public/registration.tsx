/** Fields and helpers shared by the two registration forms. */
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { DOCUMENT_ACCEPT, FileDrop } from '@/components/domain/Files';
import { DOCUMENT_TYPE } from '@/lib/labels';

export const phone = z.string().transform((v) => v.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\+?\d{7,15}$/, 'رقم هاتف غير صالح'));
export const required = z.string().trim().min(2, 'هذا الحقل مطلوب').max(200);

export const accountShape = {
  fullName: z.string().trim().min(3, 'أدخل الاسم الكامل').max(120),
  email: z.string().trim().email('بريد إلكتروني غير صالح'),
  phone,
  password: z.string().min(8, '8 محارف على الأقل').max(72),
  confirm: z.string(),
};

export const samePassword: [(v: { password: string; confirm: string }) => boolean, { path: string[]; message: string }] = [
  (v) => v.password === v.confirm,
  { path: ['confirm'], message: 'كلمتا المرور غير متطابقتين' },
];

/** Shows server-side field errors next to their inputs. */
export function applyServerErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown) {
  if (!(error instanceof ApiError)) return;
  for (const detail of error.details) {
    if (detail.field && detail.field in form.getValues()) {
      form.setError(detail.field as FieldPath<T>, { message: detail.message });
    }
  }
}

export type Documents = Record<string, File[]>;

export function DocumentFields({ types, value, onChange, showErrors }: {
  types: string[]; value: Documents; onChange: (v: Documents) => void; showErrors: boolean;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">الوثائق المهنية الإلزامية</legend>
      {types.map((type) => (
        <div key={type}>
          <FileDrop label={DOCUMENT_TYPE[type]!} accept={DOCUMENT_ACCEPT} maxMB={10} multiple={false} files={value[type] ?? []} onChange={(files) => onChange({ ...value, [type]: files })} />
          {showErrors && !value[type]?.length && <p className="mt-1 text-xs text-danger">هذه الوثيقة إلزامية</p>}
        </div>
      ))}
    </fieldset>
  );
}

export function appendDocuments(body: FormData, documents: Documents) {
  for (const [type, files] of Object.entries(documents)) {
    for (const file of files) {
      body.append('documentTypes', type);
      body.append('documents', file);
    }
  }
}
