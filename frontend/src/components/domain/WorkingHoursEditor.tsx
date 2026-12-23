import { Plus, Trash2 } from 'lucide-react';
import type { Dto, Schema } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { DAY, options } from '@/lib/labels';

export type Hour = { dayOfWeek: Schema['DayOfWeek']; startTime: string; endTime: string };

export const DEFAULT_HOURS: Hour[] = (['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'] as const).map((dayOfWeek) => ({
  dayOfWeek, startTime: '09:00', endTime: '17:00',
}));

export const toHours = (list: Dto<'WorkingHour'>[]): Hour[] =>
  list.map(({ dayOfWeek, startTime, endTime }) => ({ dayOfWeek, startTime, endTime }));

export const hoursError = (hours: Hour[]) => {
  if (!hours.length) return 'أضف يوم عمل واحداً على الأقل';
  if (hours.some((h) => !h.startTime || !h.endTime || h.endTime <= h.startTime)) return 'وقت الانتهاء يجب أن يكون بعد وقت البدء';
  return undefined;
};

export function WorkingHoursEditor({ value, onChange, error }: { value: Hour[]; onChange: (v: Hour[]) => void; error?: string }) {
  const update = (index: number, patch: Partial<Hour>) => onChange(value.map((h, i) => (i === index ? { ...h, ...patch } : h)));
  const nextDay = () => Object.keys(DAY).find((d) => !value.some((h) => h.dayOfWeek === d)) as Schema['DayOfWeek'] | undefined;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[13px] font-medium">أوقات العمل</legend>
      {value.map((h, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <select className="control !w-28 shrink-0" aria-label="اليوم" value={h.dayOfWeek} onChange={(e) => update(i, { dayOfWeek: e.target.value as Schema['DayOfWeek'] })}>
            {options(DAY).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="text-xs text-ink-muted">من</span>
          <input type="time" aria-label="من الساعة" className="control min-w-0 flex-1 !px-2" value={h.startTime} onChange={(e) => update(i, { startTime: e.target.value })} />
          <span className="text-xs text-ink-muted">إلى</span>
          <input type="time" aria-label="إلى الساعة" className="control min-w-0 flex-1 !px-2" value={h.endTime} onChange={(e) => update(i, { endTime: e.target.value })} />
          <Button variant="ghost" size="sm" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="حذف اليوم"><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
      <Button variant="secondary" size="sm" icon={Plus} disabled={!nextDay()} onClick={() => onChange([...value, { dayOfWeek: nextDay()!, startTime: '09:00', endTime: '17:00' }])}>
        إضافة يوم
      </Button>
    </fieldset>
  );
}

export const HoursList = ({ hours }: { hours: Dto<'WorkingHour'>[] }) => (
  <ul className="space-y-1">
    {hours.map((h, i) => (
      <li key={i} className="flex justify-between gap-4">
        <span className="text-ink-muted">{DAY[h.dayOfWeek]}</span>
        <span className="code">{h.startTime} – {h.endTime}</span>
      </li>
    ))}
  </ul>
);
