import type { components, paths } from './schema';

/** Every DTO comes from the Swagger contract (regenerate with `npm run api:types`). */
export type Schema = components['schemas'];

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Body<T> = T extends { content: { 'application/json': infer B } } ? B : never;
type Ok<R> = R extends { 200: infer A } ? Body<A> : R extends { 201: infer B } ? Body<B> : never;

/** `data` of the success envelope for a contract operation. */
export type Data<P extends keyof paths, M extends Method> = paths[P] extends Record<M, { responses: infer R }>
  ? Ok<R> extends { data?: infer D } ? DeepRequired<NonNullable<D>> : never
  : never;

type DeepRequired<T> = T extends (infer U)[] ? DeepRequired<U>[] : T extends object ? { [K in keyof T]-?: DeepRequired<T[K]> } : T;
/** The API always sends every documented field, so responses are read as complete objects. */
export type Dto<K extends keyof Schema> = DeepRequired<Schema[K]>;

export interface Meta { page: number; limit: number; total: number; totalPages: number }
export interface Page<T> { data: T[]; meta: Meta; unreadCount?: number }
