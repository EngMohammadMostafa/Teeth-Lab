import type { OrderStatus } from '../db/enums.js';

export interface OrderEvent {
  stepKey: string;
  cycle: number;
  actorName: string | null;
  notes: string | null;
  createdAt: Date;
}

type State = 'COMPLETED' | 'CURRENT' | 'PENDING';

export interface TimelineEntry {
  stepKey: string;
  label: string;
  state: State;
  timestamp: Date | null;
  actorName: string | null;
  notes: string | null;
}

/** The nine stages of the dentist scenario. */
const STEPS = [
  ['AGREED', 'استلام المخبر للطلب والاتفاق على تنفيذه'],
  ['DIGITAL_DESIGN', 'بدء التصميم'],
  ['MANUFACTURING', 'التصنيع'],
  ['QUALITY_CHECK', 'تدقيق الجودة داخل المخبر'],
  ['READY_FOR_DELIVERY', 'اكتمال التصنيع وتجهيز التعويض للتسليم'],
  ['DELIVERED', 'تسليم التعويض للطبيب'],
  ['INSPECTION', 'فحص الطبيب للتعويض'],
  ['ACCEPTED', 'تأكيد قبول التعويض'],
  ['COMPLETED', 'إتمام الدفع وإغلاق الطلب'],
] as const;

const FIRST_PRODUCTION_STEP = 1;
const INSPECTION_STEP = 6;

const CLOSED_LABELS: Partial<Record<OrderStatus, string>> = {
  CANCELLED: 'تم إلغاء الطلب',
  REJECTED_BY_LAB: 'رفض المخبر الطلب',
  OFFER_REJECTED_CLOSED: 'رُفض عرض السعر وأُغلق الطلب',
};

export function buildTimeline(status: OrderStatus, events: OrderEvent[]): TimelineEntry[] {
  const cycle = events.reduce((max, e) => Math.max(max, e.cycle), 1);
  const find = (key: string, c: number) => [...events].reverse().find((e) => e.stepKey === key && e.cycle === c);
  const entry = (stepKey: string, label: string, state: State, event?: OrderEvent): TimelineEntry => ({
    stepKey,
    label,
    state,
    timestamp: event?.createdAt ?? null,
    actorName: event?.actorName ?? null,
    notes: event?.notes ?? null,
  });

  // Index of the step in progress within the latest cycle (STEPS.length = all done).
  let current = 0;
  if (status === 'AGREED') current = FIRST_PRODUCTION_STEP;
  else if (status === 'IN_PROGRESS') {
    current = find('MANUFACTURING', cycle) || find('FINISHING', cycle) ? 2 : FIRST_PRODUCTION_STEP;
  } else if (status === 'QUALITY_CHECK') current = 3;
  else if (status === 'READY_FOR_DELIVERY') current = 4;
  else if (status === 'DELIVERED_AWAITING_INSPECTION') current = INSPECTION_STEP;
  else if (status === 'REWORK_REQUIRED') current = FIRST_PRODUCTION_STEP;
  else if (status === 'ACCEPTED_AWAITING_PAYMENT') current = 8;
  else if (status === 'COMPLETED') current = STEPS.length;

  const out: TimelineEntry[] = [];
  const agreed = find('AGREED', 1);

  // Earlier cycles stay visible: rework never erases history.
  for (let c = 1; c < cycle; c += 1) {
    if (c === 1) out.push(entry('AGREED', STEPS[0][1], 'COMPLETED', agreed));
    for (const [key, label] of STEPS.slice(FIRST_PRODUCTION_STEP, INSPECTION_STEP)) {
      const event = find(key, c) ?? (key === 'DIGITAL_DESIGN' ? find('PRODUCTION_STARTED', c) : undefined);
      if (event) out.push(entry(key, label, 'COMPLETED', event));
    }
    const rework = find('REWORK_REQUESTED', c + 1) ?? find('REWORK_REQUESTED', c);
    out.push(entry('REWORK_REQUESTED', `أُعيد التعويض للمخبر لإعادة العمل (الدورة ${c})`, 'COMPLETED', rework));
  }

  STEPS.forEach(([key, label], index) => {
    if (cycle > 1 && index === 0) return;
    const state: State = index < current ? 'COMPLETED' : index === current ? 'CURRENT' : 'PENDING';
    let event: OrderEvent | undefined;
    if (state !== 'PENDING') {
      if (key === 'DIGITAL_DESIGN') event = find('DIGITAL_DESIGN', cycle) ?? find('PRODUCTION_STARTED', cycle);
      else if (key === 'INSPECTION') event = find('ACCEPTED', cycle);
      else event = find(key, key === 'AGREED' ? 1 : cycle);
    }
    const shown = cycle > 1 && index < INSPECTION_STEP ? `${label} (إعادة عمل)` : label;
    out.push(entry(key, shown, state, event));
  });

  const closed = CLOSED_LABELS[status];
  if (closed) {
    const event = [...events].reverse().find((e) => ['CANCELLED', 'LAB_REJECTED', 'OFFER_REJECTED'].includes(e.stepKey));
    return [entry(status, closed, 'CURRENT', event), ...out.map((e) => ({ ...e, state: 'PENDING' as State }))];
  }
  return out;
}
