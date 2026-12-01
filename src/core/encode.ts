import { toErrorPayload, type ToolOnceError } from './errors.js';

/**
 * Text sent back to a model for a tool's return value: strings as they are, everything else
 * as JSON. `undefined` becomes an empty string because every provider requires some content.
 */
export function encodeValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  return JSON.stringify(value);
}

/** Text sent back to a model for a failed call: the same JSON body in every format. */
export function encodeError(error: ToolOnceError): string {
  return JSON.stringify(toErrorPayload(error));
}

/** True for a plain JSON object, the only shape MCP accepts as `structuredContent`. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A value that survives `JSON.stringify` unchanged. */
export type JsonValue =
  null | string | number | boolean | JsonValue[] | { [key: string]: JsonValue };

/** Round-trips a value through JSON so it can be sent where only JSON values are allowed. */
export function toJsonValue(value: unknown): JsonValue {
  const text = JSON.stringify(value) as string | undefined;
  return text === undefined ? null : (JSON.parse(text) as JsonValue);
}
