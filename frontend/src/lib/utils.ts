export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

export const orderCode = (orderId: number) => `TL-${1000 + orderId}`;

const date = new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

export const formatDate = (value?: string | null) => (value ? date.format(new Date(value)) : '—');
export const formatDateTime = (value?: string | null) => (value ? dateTime.format(new Date(value)) : '—');
export const formatMoney = (amount?: number | null, currency = 'USD') =>
  amount === undefined || amount === null
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** YYYY-MM-DD in local time, for date inputs. */
export const toDateInput = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** A date input means "by the end of that day". */
export const endOfDayIso = (value: string) => new Date(`${value}T23:59:00`).toISOString();

export const daysFromNow = (days: number) => toDateInput(new Date(Date.now() + days * 86_400_000));
