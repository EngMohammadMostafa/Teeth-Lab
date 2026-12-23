import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { api, ApiError, type Query } from './client';

export function useApi<T>(path: string, query?: Query, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery({ queryKey: [path, query ?? {}], queryFn: () => api.get<T>(path, query), ...opts });
}

export function usePage<T>(path: string, query: Query = {}, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [path, query, 'page'],
    queryFn: () => api.page<T>(path, query),
    placeholderData: keepPreviousData,
    ...opts,
  });
}

export const errorMessage = (error: unknown) => {
  if (!(error instanceof ApiError)) return 'حدث خطأ غير متوقع';
  const details = error.details.map((d) => d.message).filter((m) => m && m !== error.message);
  return details.length ? `${error.message}: ${details.join('، ')}` : error.message;
};

/** A write: shows the outcome and refreshes every query so all views stay consistent. */
export function useAction<V = void, R = unknown>(
  run: (value: V) => Promise<R>,
  opts: { success?: string; onSuccess?: (result: R, value: V) => void } = {},
) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, value) => {
      if (opts.success) toast(opts.success);
      opts.onSuccess?.(result, value);
      await client.invalidateQueries();
    },
    onError: (error) => toast(errorMessage(error), 'error'),
  });
}
