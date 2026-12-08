function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if ('_methodName' in value) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripUndefinedFields<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          isPlainObject(item) ? stripUndefinedFields(item) : item
        );
      } else if (isPlainObject(v)) {
        out[k] = stripUndefinedFields(v);
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}
