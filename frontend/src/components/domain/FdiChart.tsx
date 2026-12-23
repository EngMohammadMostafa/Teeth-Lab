import { cn } from '@/lib/utils';

const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
const NAMES = ['قاطعة مركزية', 'قاطعة جانبية', 'ناب', 'ضاحك أول', 'ضاحك ثان', 'رحى أولى', 'رحى ثانية', 'رحى ثالثة'];

/** Molars are drawn larger than incisors. */
const radiusOf = (tooth: number) => [12.5, 11.5, 13, 14, 14, 17, 16.5, 15][(tooth % 10) - 1]!;

function positions(teeth: number[], upper: boolean) {
  return teeth.map((tooth, i) => {
    // Spread the teeth along a half ellipse, patient's right on the viewer's left.
    const angle = Math.PI * (1 - (i + 0.5) / teeth.length);
    const x = 200 + 165 * Math.cos(angle);
    const y = upper ? 172 - 145 * Math.sin(angle) : 218 + 145 * Math.sin(angle);
    return { tooth, x, y };
  });
}

/** Interactive FDI World Dental Federation chart (two-digit numbering). */
export function FdiChart({ value, onToggle, className }: { value: number[]; onToggle?: (tooth: number) => void; className?: string }) {
  const teeth = [...positions(UPPER, true), ...positions(LOWER, false)];
  return (
    <div dir="ltr" className={cn('mx-auto w-full max-w-sm', className)}>
      <svg viewBox="0 0 400 390" className="w-full" role="group" aria-label="مخطط الأسنان بنظام FDI">
        <line x1="200" y1="8" x2="200" y2="382" stroke="#E2E8F0" strokeDasharray="4 4" />
        <line x1="60" y1="195" x2="340" y2="195" stroke="#E2E8F0" />
        <text x="24" y="199" fontSize="11" fill="#64748B">R</text>
        <text x="370" y="199" fontSize="11" fill="#64748B">L</text>
        <text x="200" y="120" textAnchor="middle" fontSize="12" fill="#64748B">الفك العلوي</text>
        <text x="200" y="278" textAnchor="middle" fontSize="12" fill="#64748B">الفك السفلي</text>
        {teeth.map(({ tooth, x, y }) => {
          const selected = value.includes(tooth);
          const r = radiusOf(tooth);
          return (
            <g
              key={tooth}
              role={onToggle ? 'checkbox' : undefined}
              aria-checked={onToggle ? selected : undefined}
              aria-label={`السن ${tooth} - ${NAMES[(tooth % 10) - 1]}`}
              tabIndex={onToggle ? 0 : undefined}
              onClick={() => onToggle?.(tooth)}
              onKeyDown={(e) => {
                if (onToggle && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); onToggle(tooth); }
              }}
              className={onToggle ? 'cursor-pointer [&:hover>rect]:stroke-primary' : undefined}
            >
              <title>{`${tooth} - ${NAMES[(tooth % 10) - 1]}`}</title>
              <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={r * 0.7} fill={selected ? '#2563EB' : '#FFFFFF'} stroke={selected ? '#1D4ED8' : '#CBD5E1'} strokeWidth="1.5" />
              <text x={x} y={y + 3.5} textAnchor="middle" fontSize="10.5" fontWeight="600" fill={selected ? '#FFFFFF' : '#475569'}>{tooth}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
