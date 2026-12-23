export interface ErrorDetail {
  field: string;
  message: string;
}

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: ErrorDetail[], code = 'VALIDATION_ERROR') =>
  new AppError(400, code, message, details);
export const unauthorized = (message = 'انتهت الجلسة أو بيانات الدخول غير صالحة', code = 'UNAUTHORIZED') =>
  new AppError(401, code, message);
export const forbidden = (message = 'لا تملك صلاحية تنفيذ هذا الإجراء', code = 'FORBIDDEN') =>
  new AppError(403, code, message);
export const notFound = (message = 'العنصر المطلوب غير موجود') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string, code = 'INVALID_STATE', details?: ErrorDetail[]) =>
  new AppError(409, code, message, details);
