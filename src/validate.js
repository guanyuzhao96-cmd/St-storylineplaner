// 共享校验工具：所有域共用这一套，不再每域各写一套保存/校验逻辑。
// 返回值约定：{ ok: true, value } 或 { ok: false, errors: string[] }，绝不抛错冒充成功。

export function fail(errors) {
  return { ok: false, errors: Array.isArray(errors) ? errors : [String(errors)] };
}
export function succeed(value) {
  return { ok: true, value };
}

export function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

export function requireString(obj, field, errors) {
  if (!isNonEmptyString(obj?.[field])) errors.push(`缺少必填字段：${field}`);
  return obj?.[field];
}

export function requireWorldBookId(obj, errors) {
  requireString(obj, 'worldBookId', errors);
  return obj?.worldBookId;
}

export function newId(prefix = 'slp') {
  const c = globalThis.crypto;
  const uuid = c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}
