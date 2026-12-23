import { useApi } from '@/api/hooks';
import type { Dto } from '@/api/types';
import { Query } from '@/components/ui/Display';
import { Checkbox } from '@/components/ui/Field';

/** Multi-select over the unified prosthesis catalog managed by the administrator. */
export function TypeSelector({ value, onChange, error }: { value: number[]; onChange: (v: number[]) => void; error?: string }) {
  const types = useApi<Dto<'ProsthesisType'>[]>('/prosthesis-types');
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-medium">أنواع التعويضات التي يقدمها المخبر</legend>
      <Query query={types}>
        {(list) => (
          <div className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
            {list.map((t) => (
              <Checkbox
                key={t.prosthesisTypeId}
                label={<span dir="ltr">{t.name}</span>}
                checked={value.includes(t.prosthesisTypeId)}
                onChange={(e) => onChange(e.target.checked ? [...value, t.prosthesisTypeId] : value.filter((id) => id !== t.prosthesisTypeId))}
              />
            ))}
          </div>
        )}
      </Query>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </fieldset>
  );
}
