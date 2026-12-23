/** Validates live responses against the schemas in the Swagger contract. */
import fs from 'node:fs';
import { parse } from 'yaml';
import { CONTRACT_PATH } from '../src/app.js';

type Schema = {
  $ref?: string;
  allOf?: Schema[];
  type?: string;
  format?: string;
  enum?: unknown[];
  nullable?: boolean;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
};
type Operation = { responses: Record<string, { $ref?: string; content?: Record<string, { schema: Schema }> }> };

const doc = parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

export const operations = Object.entries(doc.paths as Record<string, Record<string, Operation>>).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([method]) => METHODS.includes(method))
    .map(([method, operation]) => ({
      method,
      path,
      operation,
      pattern: new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}$`),
    })),
);

const deref = (ref: string) => ref.slice(2).split('/').reduce((node, key) => node[key], doc);

function flatten(schema: Schema): Schema {
  if (schema.$ref) {
    const { $ref, ...rest } = schema;
    return { ...flatten(deref($ref)), ...rest };
  }
  if (!schema.allOf) return schema;
  return schema.allOf.map(flatten).reduce<Schema>(
    (all, part) => ({
      ...all,
      ...part,
      properties: { ...all.properties, ...part.properties },
      required: [...(all.required ?? []), ...(part.required ?? [])],
    }),
    { type: 'object' },
  );
}

function check(value: unknown, raw: Schema, at: string, problems: string[]) {
  const schema = flatten(raw);
  if (value === null || value === undefined) {
    if (!schema.nullable) problems.push(`${at}: null but not nullable`);
    return;
  }
  if (schema.enum && !schema.enum.includes(value)) problems.push(`${at}: ${JSON.stringify(value)} not in enum`);
  const type = schema.type ?? (schema.properties ? 'object' : undefined);
  if (type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return void problems.push(`${at}: expected object`);
    if (!schema.properties) return;
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!(key in schema.properties)) problems.push(`${at}.${key}: not in contract`);
    }
    for (const [key, child] of Object.entries(schema.properties)) {
      // Every documented field is expected; only error details are genuinely optional.
      if (!(key in record)) {
        if (`${at}.${key}` !== 'body.error.details') problems.push(`${at}.${key}: missing`);
      }
      else if (record[key] === null && !schema.required?.includes(key)) continue;
      else check(record[key], child, `${at}.${key}`, problems);
    }
  } else if (type === 'array') {
    if (!Array.isArray(value)) return void problems.push(`${at}: expected array`);
    value.forEach((entry, i) => check(entry, schema.items ?? {}, `${at}[${i}]`, problems));
  } else if (type === 'integer') {
    if (!Number.isInteger(value)) problems.push(`${at}: expected integer`);
  } else if (type === 'number') {
    if (typeof value !== 'number') problems.push(`${at}: expected number`);
  } else if (type === 'boolean') {
    if (typeof value !== 'boolean') problems.push(`${at}: expected boolean`);
  } else if (type === 'string') {
    if (typeof value !== 'string') problems.push(`${at}: expected string`);
    else if (schema.format === 'date-time' && !/^\d{4}-\d\d-\d\dT/.test(value)) problems.push(`${at}: not a date-time`);
  }
}

export const seen = new Set<string>();
export const violations = new Set<string>();

export function record(method: string, url: string, status: number, body: unknown) {
  const pathname = url.split('?')[0]!.replace(/^\/api\/v1/, '');
  const candidates = operations.filter((o) => o.method === method && o.pattern.test(pathname));
  // Literal paths win over parameterised ones (e.g. /notifications/read-all).
  const match = candidates.sort((a, b) => a.path.split('{').length - b.path.split('{').length)[0];
  if (!match) return void violations.add(`${method.toUpperCase()} ${pathname}: not in contract`);
  const label = `${match.method.toUpperCase()} ${match.path}`;
  if (status < 300) seen.add(label);
  const response = match.operation.responses[String(status)];
  if (!response) {
    if (status < 300) violations.add(`${label}: undocumented status ${status}`);
    return;
  }
  const schema = (response.$ref ? deref(response.$ref) : response).content?.['application/json']?.schema;
  if (!schema) return;
  const problems: string[] = [];
  check(body, schema, 'body', problems);
  for (const problem of problems) violations.add(`${label} ${status} ${problem.replace(/\[\d+\]/g, '[]')}`);
}
