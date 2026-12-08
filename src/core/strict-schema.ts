import { ToolDefinitionError } from './errors.js';
import type { JsonObjectSchema, ProviderJsonSchema } from './schema.js';

/**
 * OpenAI strict mode (Structured Outputs for function calling) accepts a subset of JSON Schema:
 * every object lists all of its properties in `required` and sets `additionalProperties: false`.
 * Keywords outside the subset are rejected by the API, so they are rejected here, at export time.
 */
const UNSUPPORTED_KEYWORDS = [
  'allOf',
  'not',
  'if',
  'then',
  'else',
  'patternProperties',
  'propertyNames',
  'dependentRequired',
  'dependentSchemas',
  'dependencies',
  'prefixItems',
  'additionalItems',
  'unevaluatedItems',
  'unevaluatedProperties',
  'contains',
  'minContains',
  'maxContains',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'contentEncoding',
  'contentMediaType',
  'contentSchema',
  '$anchor',
  '$dynamicAnchor',
  '$dynamicRef',
] as const;

type Schema = Record<string, unknown>;

/**
 * Rewrites an arguments schema into the form OpenAI strict mode accepts: every property becomes
 * required, a property that was optional becomes nullable (send `null` to leave it out), and every
 * object is closed with `additionalProperties: false`. `oneOf` (Zod discriminated unions) becomes
 * `anyOf`; the Zod schema still validates every call.
 *
 * @throws ToolDefinitionError when the schema uses something strict mode cannot express, such as
 * records, open objects, tuples or intersections that Zod could not merge.
 */
export function toStrictJsonSchema(toolName: string, schema: JsonObjectSchema): ProviderJsonSchema {
  const root = structuredClone(schema) as Schema;
  const fail = (path: readonly string[], reason: string): never => {
    throw new ToolDefinitionError(
      toolName,
      `cannot export in OpenAI strict mode: ${reason} at ${formatPath(path)}`,
    );
  };
  const visit = (node: unknown, path: readonly string[]): void => {
    if (!isSchema(node)) return fail(path, 'boolean or non-object schema');
    for (const keyword of UNSUPPORTED_KEYWORDS) {
      if (node[keyword] !== undefined) fail(path, `unsupported keyword "${keyword}"`);
    }
    if (Array.isArray(node.oneOf)) {
      node.anyOf = node.oneOf;
      delete node.oneOf;
    }
    if (isObjectSchema(node)) closeObject(node, root, path, fail);
    if (isArraySchema(node) && node.items === undefined) fail(path, 'array without "items"');
    for (const [child, childPath] of children(node, path)) visit(child, childPath);
  };
  visit(root, []);
  return root as unknown as ProviderJsonSchema;
}

function closeObject(
  node: Schema,
  root: Schema,
  path: readonly string[],
  fail: (path: readonly string[], reason: string) => never,
): void {
  if (node.additionalProperties !== undefined && node.additionalProperties !== false) {
    fail(path, 'an object that allows extra keys (z.record, z.looseObject or .catchall)');
  }
  node.additionalProperties = false;
  const properties = isSchema(node.properties) ? node.properties : {};
  node.properties = properties;
  const required = new Set(Array.isArray(node.required) ? (node.required as string[]) : []);
  for (const [key, property] of Object.entries(properties)) {
    if (!required.has(key) && !acceptsNull(property, root)) properties[key] = withNull(property);
  }
  node.required = Object.keys(properties);
}

/** A copy of `value` where `null` for an optional, non-nullable property is left out instead. */
export function omitNullOptionals(schema: JsonObjectSchema, value: unknown): unknown {
  const root = schema as Schema;
  const walk = (node: unknown, current: unknown, seen: ReadonlySet<string>): unknown => {
    if (!isSchema(node)) return current;
    if (typeof node.$ref === 'string') {
      if (seen.has(node.$ref)) return current;
      return walk(resolveRef(root, node.$ref), current, new Set([...seen, node.$ref]));
    }
    const branch = matchingBranch(node, current, root);
    if (branch !== undefined) return walk(branch, current, seen);
    if (Array.isArray(current)) {
      return node.items === undefined
        ? current
        : current.map((item) => walk(node.items, item, new Set()));
    }
    if (!isPlainObject(current) || !isSchema(node.properties)) return current;
    const properties = node.properties;
    const required = Array.isArray(node.required) ? (node.required as string[]) : [];
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(current)) {
      const property = properties[key];
      if (property === undefined) {
        result[key] = item;
      } else if (item === null && !required.includes(key) && !acceptsNull(property, root)) {
        continue;
      } else {
        result[key] = walk(property, item, new Set());
      }
    }
    return result;
  };
  return walk(root, value, new Set());
}

/** The single union branch an object value belongs to, told apart by its `const` properties. */
function matchingBranch(node: Schema, value: unknown, root: Schema): unknown {
  const branches = Array.isArray(node.anyOf)
    ? node.anyOf
    : Array.isArray(node.oneOf)
      ? node.oneOf
      : [];
  if (branches.length === 0) return undefined;
  const candidates = branches.filter((branch) => fits(branch, value, root));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function fits(branch: unknown, value: unknown, root: Schema): boolean {
  const schema =
    isSchema(branch) && typeof branch.$ref === 'string' ? resolveRef(root, branch.$ref) : branch;
  if (!isSchema(schema)) return false;
  if (value === null) return acceptsNull(schema, root);
  if (Array.isArray(value)) return isArraySchema(schema);
  if (!isPlainObject(value)) return !isObjectSchema(schema) && !isArraySchema(schema);
  if (!isObjectSchema(schema)) return false;
  const properties = isSchema(schema.properties) ? schema.properties : {};
  return Object.entries(properties).every(
    ([key, property]) =>
      !isSchema(property) || !('const' in property) || property.const === value[key],
  );
}

/** Whether `null` is a valid value for the schema (conservative: unknown shapes say no). */
function acceptsNull(node: unknown, root: Schema, seen: ReadonlySet<string> = new Set()): boolean {
  if (!isSchema(node)) return node === true;
  if (typeof node.$ref === 'string') {
    if (seen.has(node.$ref)) return false;
    return acceptsNull(resolveRef(root, node.$ref), root, new Set([...seen, node.$ref]));
  }
  const union = Array.isArray(node.anyOf)
    ? node.anyOf
    : Array.isArray(node.oneOf)
      ? node.oneOf
      : undefined;
  if (union !== undefined) return union.some((branch) => acceptsNull(branch, root, seen));
  if ('const' in node) return node.const === null;
  if (Array.isArray(node.enum)) return node.enum.includes(null);
  const type = node.type;
  if (type === undefined) return false;
  return type === 'null' || (Array.isArray(type) && type.includes('null'));
}

/** Adds `null` to a schema: in `type` (and `enum`) when it has one, otherwise as an `anyOf` branch. */
function withNull(node: unknown): unknown {
  if (!isSchema(node)) return node;
  if (typeof node.type === 'string' && node.$ref === undefined && !('const' in node)) {
    const nullable: Schema = { ...node, type: [node.type, 'null'] };
    if (Array.isArray(node.enum)) nullable.enum = [...(node.enum as unknown[]), null];
    return nullable;
  }
  const { description, default: fallback, ...rest } = node;
  return {
    ...(description === undefined ? {} : { description }),
    anyOf: [rest, { type: 'null' }],
    ...(fallback === undefined ? {} : { default: fallback }),
  };
}

function children(node: Schema, path: readonly string[]): [unknown, string[]][] {
  const result: [unknown, string[]][] = [];
  if (isSchema(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) {
      result.push([child, [...path, key]]);
    }
  }
  if (node.items !== undefined) result.push([node.items, [...path, '[]']]);
  if (Array.isArray(node.anyOf))
    node.anyOf.forEach((child, index) =>
      result.push([child, [...path, `anyOf[${String(index)}]`]]),
    );
  for (const key of ['$defs', 'definitions'] as const) {
    const definitions = node[key];
    if (isSchema(definitions)) {
      for (const [name, child] of Object.entries(definitions))
        result.push([child, [...path, `${key}.${name}`]]);
    }
  }
  return result;
}

function resolveRef(root: Schema, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  let current: unknown = root;
  for (const part of ref.slice(2).split('/')) {
    const key = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~');
    current = isSchema(current) ? current[key] : undefined;
  }
  return current;
}

function isObjectSchema(node: Schema): boolean {
  return (
    node.type === 'object' ||
    (Array.isArray(node.type) && node.type.includes('object')) ||
    node.properties !== undefined
  );
}

function isArraySchema(node: Schema): boolean {
  return node.type === 'array' || (Array.isArray(node.type) && node.type.includes('array'));
}

function isSchema(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isSchema(value);
}

function formatPath(path: readonly string[]): string {
  return path.length === 0 ? 'the root' : `"${path.join('.')}"`;
}
