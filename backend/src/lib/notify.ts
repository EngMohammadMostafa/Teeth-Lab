import type { DB } from '../db/client.js';
import { notifications } from '../db/schema.js';
import type { NOTIFICATION_REF_TYPES, NOTIFICATION_TYPES } from '../db/enums.js';

export interface NewNotification {
  userId: number;
  type: (typeof NOTIFICATION_TYPES)[number];
  title: string;
  message: string;
  referenceType: (typeof NOTIFICATION_REF_TYPES)[number];
  referenceId?: number | null;
}

/** Call with the surrounding transaction so a notification never outlives a rolled-back change. */
export async function notify(tx: DB, ...items: NewNotification[]) {
  if (items.length) await tx.insert(notifications).values(items);
}
