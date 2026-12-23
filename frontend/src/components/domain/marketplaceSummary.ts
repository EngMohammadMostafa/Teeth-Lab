import type { Dto } from '@/api/types';

export const summarize = (items: Dto<'ProsthesisItem'>[]) =>
  items.map((i) => `${i.prosthesisTypeName} (${i.fdiToothNumbers.join(', ')})`).join(' + ');
