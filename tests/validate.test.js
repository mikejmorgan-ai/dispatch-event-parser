import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { validate } from '../src/validate.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// --- valid examples ---

const BASE_PICKUP = {
  type: 'picked_up',
  load_ref: 'LOAD-001',
  source: 'email',
  raw_ref: '<msg001@fakemailserver.example>',
  confidence: 0.9,
  time: '2024-12-18T08:30:00-06:00',
  location: { city: 'Chicago', state: 'IL' },
};

test('valid picked_up passes', () => {
  assert.deepEqual(validate(BASE_PICKUP), { ok: true, errors: [] });
});

test('valid detention_start passes', () => {
  const result = validate({
    type: 'detention_start',
    load_ref: 'LOAD-004',
    source: 'sms',
    raw_ref: 'sms-20241218-det',
    confidence: 0.85,
    time: '2024-12-18T10:00:00-05:00',
    stop: 2,
  });
  assert.deepEqual(result, { ok: true, errors: [] });
});

test('all examples in examples/ pass validation', () => {
  const examplesDir = join(__dirname, '..', 'examples');
  const files = readdirSync(examplesDir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 14, `expected at least 14 example files, found ${files.length}`);
  for (const file of files) {
    const event = JSON.parse(readFileSync(join(examplesDir, file), 'utf8'));
    const result = validate(event);
    assert.deepEqual(result, { ok: true, errors: [] }, `${file} failed: ${JSON.stringify(result.errors)}`);
  }
});

// --- invalid cases ---

test('non-object input returns error', () => {
  const result = validate('not an object');
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '(root)'));
});

test('null input returns error', () => {
  const result = validate(null);
  assert.equal(result.ok, false);
});

test('missing type field', () => {
  const { type: _, ...ev } = BASE_PICKUP;
  const result = validate(ev);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/type'), JSON.stringify(result.errors));
});

test('unknown event type', () => {
  const result = validate({ ...BASE_PICKUP, type: 'flat_tire' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/type'));
});

test('invalid source value', () => {
  const result = validate({ ...BASE_PICKUP, source: 'fax' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/source'));
});

test('confidence above 1', () => {
  const result = validate({ ...BASE_PICKUP, confidence: 1.5 });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/confidence'));
});

test('confidence below 0', () => {
  const result = validate({ ...BASE_PICKUP, confidence: -0.1 });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/confidence'));
});

test('missing load_ref', () => {
  const { load_ref: _, ...ev } = BASE_PICKUP;
  const result = validate(ev);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/load_ref'));
});

test('invalid datetime — no timezone offset', () => {
  const result = validate({ ...BASE_PICKUP, time: '2024-12-18T08:30:00' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/time'));
});

test('invalid datetime — wrong format', () => {
  const result = validate({ ...BASE_PICKUP, time: '12/18/2024 08:30 AM' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/time'));
});

test('invalid state code — lowercase', () => {
  const result = validate({ ...BASE_PICKUP, location: { city: 'Chicago', state: 'il' } });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/location/state'));
});

test('missing location for picked_up', () => {
  const { location: _, ...ev } = BASE_PICKUP;
  const result = validate(ev);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path.startsWith('/location')));
});

test('delivered — missing pod', () => {
  const result = validate({
    type: 'delivered',
    load_ref: 'LOAD-002',
    source: 'email',
    raw_ref: '<msg002@fakemailserver.example>',
    confidence: 0.95,
    time: '2024-12-19T16:00:00-06:00',
    location: { city: 'Dallas', state: 'TX' },
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/pod'));
});

test('exception — invalid kind', () => {
  const result = validate({
    type: 'exception',
    load_ref: 'LOAD-003',
    source: 'sms',
    raw_ref: 'sms-99999',
    confidence: 0.7,
    kind: 'pothole',
    detail: 'damage from road hazard',
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/kind'));
});

test('detention_end — stop must be integer >= 1', () => {
  const result = validate({
    type: 'detention_end',
    load_ref: 'LOAD-005',
    source: 'sms',
    raw_ref: 'sms-20241218-det2',
    confidence: 0.8,
    time: '2024-12-18T12:00:00-05:00',
    stop: 0,
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/stop'));
});

test('eta_update — missing stop', () => {
  const result = validate({
    type: 'eta_update',
    load_ref: 'LOAD-006',
    source: 'email',
    raw_ref: '<eta-update@fakecarrier.example>',
    confidence: 0.82,
    eta: '2024-12-20T14:00:00-06:00',
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/stop'));
});

test('delayed — missing reason', () => {
  const result = validate({
    type: 'delayed',
    load_ref: 'LOAD-007',
    source: 'sms',
    raw_ref: 'sms-delay-007',
    confidence: 0.65,
    new_eta: '2024-12-21T10:00:00-06:00',
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.path === '/reason'));
});
