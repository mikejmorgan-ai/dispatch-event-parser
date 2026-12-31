import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Load schema JSON for tooling reference; validation is implemented natively below.
const __filename = fileURLToPath(import.meta.url);
export const schema = JSON.parse(
  readFileSync(join(dirname(__filename), '..', 'schema', 'event.schema.json'), 'utf8')
);

// ISO 8601 date-time with mandatory timezone offset (Z or ±HH:MM)
const ISO_DT_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const STATE_RE = /^[A-Z]{2}$/;
const SOURCES = new Set(['email', 'sms']);
const KINDS = new Set(['breakdown', 'refusal', 'damage', 'os_and_d', 'other']);
const KNOWN_TYPES = new Set([
  'picked_up', 'delivered', 'eta_update', 'delayed',
  'detention_start', 'detention_end', 'exception',
]);

function e(path, message) { return { path, message }; }

function checkDt(val, path) {
  if (typeof val !== 'string' || !ISO_DT_TZ.test(val))
    return [e(path, 'must be an ISO 8601 date-time with timezone offset (e.g. 2024-01-01T12:00:00-05:00)')];
  return [];
}

function checkLocation(loc, path) {
  if (!loc || typeof loc !== 'object' || Array.isArray(loc))
    return [e(path, 'must be an object with city and state')];
  const errors = [];
  if (typeof loc.city !== 'string' || !loc.city)
    errors.push(e(`${path}/city`, 'required non-empty string'));
  if (!STATE_RE.test(loc.state ?? ''))
    errors.push(e(`${path}/state`, 'required 2-letter uppercase state code (e.g. TX, CA)'));
  return errors;
}

const TYPE_RULES = {
  picked_up(ev) {
    return [...checkDt(ev.time, '/time'), ...checkLocation(ev.location, '/location')];
  },
  delivered(ev) {
    return [
      ...checkDt(ev.time, '/time'),
      ...checkLocation(ev.location, '/location'),
      ...(typeof ev.pod === 'string' && ev.pod ? [] : [e('/pod', 'required non-empty string')]),
    ];
  },
  eta_update(ev) {
    return [
      ...checkDt(ev.eta, '/eta'),
      ...(Number.isInteger(ev.stop) && ev.stop >= 1 ? [] : [e('/stop', 'required integer ≥ 1')]),
    ];
  },
  delayed(ev) {
    return [
      ...(typeof ev.reason === 'string' && ev.reason ? [] : [e('/reason', 'required non-empty string')]),
      ...checkDt(ev.new_eta, '/new_eta'),
    ];
  },
  detention_start(ev) {
    return [
      ...checkDt(ev.time, '/time'),
      ...(Number.isInteger(ev.stop) && ev.stop >= 1 ? [] : [e('/stop', 'required integer ≥ 1')]),
    ];
  },
  detention_end(ev) {
    return [
      ...checkDt(ev.time, '/time'),
      ...(Number.isInteger(ev.stop) && ev.stop >= 1 ? [] : [e('/stop', 'required integer ≥ 1')]),
    ];
  },
  exception(ev) {
    return [
      ...(KINDS.has(ev.kind) ? [] : [e('/kind', `must be one of: ${[...KINDS].join(', ')}`)]),
      ...(typeof ev.detail === 'string' && ev.detail ? [] : [e('/detail', 'required non-empty string')]),
    ];
  },
};

/**
 * Validate a parsed dispatch event against the schema.
 * @param {unknown} event - The object to validate.
 * @returns {{ ok: boolean, errors: Array<{path: string, message: string}> }}
 */
export function validate(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event))
    return { ok: false, errors: [e('(root)', 'event must be a plain object')] };

  const errors = [];

  if (!KNOWN_TYPES.has(event.type))
    errors.push(e('/type', `must be one of: ${[...KNOWN_TYPES].join(', ')}`));
  if (typeof event.load_ref !== 'string' || !event.load_ref)
    errors.push(e('/load_ref', 'required non-empty string'));
  if (!SOURCES.has(event.source))
    errors.push(e('/source', 'must be "email" or "sms"'));
  if (typeof event.raw_ref !== 'string' || !event.raw_ref)
    errors.push(e('/raw_ref', 'required non-empty string'));
  if (typeof event.confidence !== 'number' || event.confidence < 0 || event.confidence > 1)
    errors.push(e('/confidence', 'must be a number in [0, 1]'));

  const typeRules = TYPE_RULES[event.type];
  if (typeRules) errors.push(...typeRules(event));

  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}
