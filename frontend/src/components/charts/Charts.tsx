import { useState, type ReactNode } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Card, Empty } from '@/components/ui/Display';

export interface Series { key: string; label: string; color: string }
type Row = Record<string, string | number>;

const AXIS = { stroke: '#94A3B8', fontSize: 11, tickLine: false, axisLine: false } as const;
const TOOLTIP = {
  contentStyle: { borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12, direction: 'rtl' as const },
  itemStyle: { color: '#0F172A' },
};

const Legend = ({ series }: { series: Series[] }) => (
  <ul className="mb-2 flex flex-wrap gap-4 text-xs text-ink-muted">
    {series.map((s) => (
      <li key={s.key} className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
        {s.label}
      </li>
    ))}
  </ul>
);

/** Every chart can be read as a table as well. */
function ChartCard({ title, rows, nameKey, series, legend, children }: {
  title: string; rows: Row[]; nameKey: string; series: Series[]; legend?: boolean; children: ReactNode;
}) {
  const [table, setTable] = useState(false);
  return (
    <Card title={title} actions={<button type="button" className="text-xs text-primary" onClick={() => setTable(!table)}>{table ? 'عرض الرسم' : 'عرض كجدول'}</button>}>
      {!rows.length ? (
        <Empty title="لا توجد بيانات بعد" />
      ) : table ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-ink-muted">
              <th className="py-2 text-start font-medium">البند</th>
              {series.map((s) => <th key={s.key} className="py-2 text-start font-medium">{s.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                <td className="py-2">{r[nameKey]}</td>
                {series.map((s) => <td key={s.key} className="py-2 font-num">{r[s.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          {legend && series.length > 1 && <Legend series={series} />}
          {children}
        </>
      )}
    </Card>
  );
}

export function TrendChart({ title, rows, series }: { title: string; rows: Row[]; series: Series[] }) {
  return (
    <ChartCard title={title} rows={rows} nameKey="name" series={series} legend>
      <div dir="ltr" className="h-64">
        <ResponsiveContainer>
          <AreaChart data={rows} margin={{ top: 8, right: 0, left: 8, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="#E2E8F0" vertical={false} />
            {/* Time runs right to left, like the rest of the interface. */}
            <XAxis dataKey="name" reversed {...AXIS} />
            <YAxis orientation="right" allowDecimals={false} width={32} {...AXIS} />
            <Tooltip {...TOOLTIP} />
            {series.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} fill={`url(#fill-${s.key})`} dot={{ r: 3, fill: s.color }} activeDot={{ r: 5 }} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

export function DonutChart({ title, parts }: { title: string; parts: { name: string; value: number; color: string }[] }) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <ChartCard title={title} rows={total ? parts : []} nameKey="name" series={[{ key: 'value', label: 'العدد', color: '#2563EB' }]}>
      <div className="flex flex-wrap items-center justify-center gap-6">
        <div dir="ltr" className="relative h-48 w-48">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={shown} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} stroke="#FFFFFF" strokeWidth={2}>
                {shown.map((p) => <Cell key={p.name} fill={p.color} />)}
              </Pie>
              <Tooltip {...TOOLTIP} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-num text-2xl font-semibold">{total}</span>
            <span className="text-xs text-ink-muted">الإجمالي</span>
          </div>
        </div>
        <ul className="space-y-2">
          {parts.map((p) => (
            <li key={p.name} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
              <span className="min-w-[110px] text-ink-muted">{p.name}</span>
              <span className="font-num font-semibold">{p.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  );
}

/** Horizontal bars; several series are stacked with a surface gap between them. */
export function BarsChart({ title, rows, series, onSelect }: {
  title: string; rows: Row[]; series: Series[]; onSelect?: (row: Row) => void;
}) {
  return (
    <ChartCard title={title} rows={rows} nameKey="name" series={series} legend>
      <div dir="ltr" style={{ height: Math.max(180, rows.length * 40 + 30) }}>
        <ResponsiveContainer>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 0, left: 8, bottom: 0 }} barSize={16}>
            <CartesianGrid stroke="#E2E8F0" horizontal={false} />
            <XAxis type="number" reversed allowDecimals={false} domain={[0, 'dataMax']} {...AXIS} />
            <YAxis type="category" dataKey="name" orientation="right" width={130} {...AXIS} />
            <Tooltip {...TOOLTIP} cursor={{ fill: '#F1F5F9' }} />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="total"
                fill={s.color}
                stroke="#FFFFFF"
                strokeWidth={2}
                radius={i === series.length - 1 ? [0, 4, 4, 0] : 0}
                cursor={onSelect ? 'pointer' : undefined}
                onClick={(entry) => onSelect?.(entry.payload as Row)}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
