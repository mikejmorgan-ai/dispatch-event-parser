import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fromEml, fromTwilioWebhook } from "../src/adapters/index.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/adapters/${name}`, import.meta.url));
const INPUT_KEYS = ["raw_ref", "received_at", "source", "text"];

function simpleEml(body, extraHeaders = "") {
  const lines = ["From: Sender <sender@example.test>", "To: Receiver <receiver@example.test>"];
  const headers = extraHeaders.trim();
  if (headers) {
    lines.push(headers);
  }
  lines.push("MIME-Version: 1.0", 'Content-Type: text/plain; charset="utf-8"', "", body, "");
  return lines.join("\n");
}

test("fromEml returns the parser input shape", () => {
  const input = fromEml(fixture("multipart-alternative.eml"));
  assert.deepEqual(Object.keys(input).sort(), INPUT_KEYS);
  assert.equal(input.source, "email");
  assert.equal(typeof input.text, "string");
  assert.equal(typeof input.raw_ref, "string");
  assert.ok(!Number.isNaN(Date.parse(input.received_at)));
});

test("fromEml decodes multipart/alternative and prefers text/plain over HTML", () => {
  const input = fromEml(fixture("multipart-alternative.eml"));
  assert.equal(input.text, "Loaded at shipper, rolling to Dallas \u2014 ETA 4pm.");
  assert.equal(input.raw_ref, "alt-0001@example.test");
  assert.equal(input.received_at, "2026-01-05T14:02:00.000Z");
});

test("fromEml decodes quoted-printable body and strips the quoted reply", () => {
  const input = fromEml(fixture("quoted-printable.eml"));
  assert.equal(input.text, "We\u2019re stuck at the receiver \u2014 no doors available until tomorrow morning.");
  assert.equal(input.raw_ref, "qp-0002@example.test");
  assert.equal(input.received_at, "2026-01-06T15:30:00.000Z");
});

test("fromEml decodes base64 body and strips the quoted reply", () => {
  const input = fromEml(fixture("base64.eml"));
  assert.equal(input.text, "Picked up load TEST-1003 at 09:40. Driver says traffic is light.");
  assert.equal(input.raw_ref, "b64-0003@example.test");
});

test("fromEml converts an HTML-only body to text and strips signature and blockquote", () => {
  const input = fromEml(fixture("html-only.eml"));
  assert.equal(
    input.text,
    "Delivered & signed at 4:40pm. POD attached.\n\nGate code: 4411 *\n\nReceiver\u2019s dock is closed now.",
  );
  assert.ok(!input.text.includes("<"), "HTML tags must be removed");
  assert.ok(!input.text.includes("Sent from my iPhone"), "signature must be removed");
  assert.ok(!input.text.includes("Was it delivered"), "blockquote must be removed");
  assert.equal(input.raw_ref, "html-0004@example.test");
});

test("fromEml handles nested multipart, ignores attachments and does not pick HTML when plain exists", () => {
  const input = fromEml(fixture("nested-multipart.eml"));
  assert.equal(input.text, "Loaded at shipper at 07:10.");
  assert.equal(input.raw_ref, "nested-0005@example.test");
});

test("fromEml accepts Uint8Array and ArrayBuffer input", () => {
  const raw = fixture("multipart-alternative.eml");
  const expected = fromEml(raw);
  assert.deepEqual(fromEml(new Uint8Array(raw)), expected);
  assert.deepEqual(fromEml(new Uint8Array(raw).buffer), expected);
});

test("fromEml handles CRLF line endings", () => {
  const crlf = fixture("quoted-printable.eml").toString("latin1").replace(/\n/g, "\r\n");
  const input = fromEml(Buffer.from(crlf, "latin1"));
  assert.equal(input.text, "We\u2019re stuck at the receiver \u2014 no doors available until tomorrow morning.");
  assert.equal(input.raw_ref, "qp-0002@example.test");
});

test("fromEml strips an Outlook style quoted reply", () => {
  const raw = simpleEml(
    [
      "Detention started at the receiver.",
      "",
      "-----Original Message-----",
      "From: Broker <broker@example.test>",
      "Sent: Monday, January 5, 2026 1:00 PM",
      "To: Sender <sender@example.test>",
      "Subject: RE: TEST-2006",
      "",
      "Any update?",
    ].join("\n"),
    "Message-ID: <outlook-2006@example.test>\nDate: Mon, 05 Jan 2026 14:02:00 +0000",
  );
  const input = fromEml(raw);
  assert.equal(input.text, "Detention started at the receiver.");
});

test("fromEml strips an Outlook header block without a separator", () => {
  const raw = simpleEml(
    [
      "Doors are open now.",
      "",
      "From: Broker <broker@example.test>",
      "Sent: Monday, January 5, 2026 1:00 PM",
      "To: Sender <sender@example.test>",
      "Subject: RE: TEST-2007",
      "",
      "Original text",
    ].join("\n"),
    "Message-ID: <outlook-2007@example.test>\nDate: Mon, 05 Jan 2026 14:02:00 +0000",
  );
  assert.equal(fromEml(raw).text, "Doors are open now.");
});

test("fromEml strips a wrapped Gmail style reply header", () => {
  const raw = simpleEml(
    [
      "Rolling to Dallas now.",
      "",
      "On Mon, 5 Jan 2026 at 13:00, Broker <",
      "broker@example.test> wrote:",
      "> Where is the truck?",
    ].join("\n"),
    "Message-ID: <gmail-2008@example.test>\nDate: Mon, 05 Jan 2026 14:02:00 +0000",
  );
  assert.equal(fromEml(raw).text, "Rolling to Dallas now.");
});

test("fromEml strips mobile signatures", () => {
  const raw = simpleEml(
    "Loaded and leaving the dock.\n\nSent from my iPhone",
    "Message-ID: <sig-2009@example.test>\nDate: Mon, 05 Jan 2026 14:02:00 +0000",
  );
  assert.equal(fromEml(raw).text, "Loaded and leaving the dock.");
});

test("fromEml keeps content that only looks like a quote header", () => {
  const raw = simpleEml(
    "On my way to the shipper, will call when loaded.",
    "Message-ID: <lookalike-2010@example.test>\nDate: Mon, 05 Jan 2026 14:02:00 +0000",
  );
  assert.equal(fromEml(raw).text, "On my way to the shipper, will call when loaded.");
});

test("fromEml respects the declared charset", () => {
  const raw = [
    "From: Sender <sender@example.test>",
    "Message-ID: <latin1-2011@example.test>",
    "Date: Mon, 05 Jan 2026 14:02:00 +0000",
    'Content-Type: text/plain; charset="iso-8859-1"',
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "Caf=E9 open, bay 3.",
    "",
  ].join("\n");
  assert.equal(fromEml(raw).text, "Caf\u00e9 open, bay 3.");
});

test("fromEml falls back to a content hash when Message-ID is missing", () => {
  const raw = [
    "From: Sender <sender@example.test>",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    "No message id on this one.",
    "",
  ].join("\n");
  const first = fromEml(raw);
  const second = fromEml(raw);
  assert.match(first.raw_ref, /^sha256:[0-9a-f]{16}$/);
  assert.equal(first.raw_ref, second.raw_ref);
  assert.equal(first.text, "No message id on this one.");
  assert.ok(!Number.isNaN(Date.parse(first.received_at)));
});

test("fromEml rejects input that is not an email buffer or string", () => {
  assert.throws(() => fromEml(null), TypeError);
  assert.throws(() => fromEml(42), TypeError);
});

test("fromEml accepts a raw message string", () => {
  const raw = [
    "From: Sender <sender@example.test>",
    "Message-ID: <string-2012@example.test>",
    "Date: Mon, 05 Jan 2026 14:02:00 +0000",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    "Caf\u00e9 at dock, bay 3.",
    "",
  ].join("\r\n");
  const input = fromEml(raw);
  assert.equal(input.text, "Caf\u00e9 at dock, bay 3.");
  assert.equal(input.raw_ref, "string-2012@example.test");
});

test("fromTwilioWebhook maps an inbound SMS form payload", () => {
  const before = Date.now();
  const input = fromTwilioWebhook(fixture("twilio-inbound-sms.txt").toString("utf8"));
  assert.deepEqual(Object.keys(input).sort(), INPUT_KEYS);
  assert.equal(input.text, "At receiver, no doors. Detention started 10:15.");
  assert.equal(input.source, "sms");
  assert.equal(input.raw_ref, "SM00000000000000000000000000000001");
  const received = Date.parse(input.received_at);
  assert.ok(received >= before && received <= Date.now(), "received_at defaults to the time the webhook is handled");
});

test("fromTwilioWebhook accepts a JSON payload with DateCreated", () => {
  const input = fromTwilioWebhook(fixture("twilio-inbound-sms.json").toString("utf8"));
  assert.equal(input.text, "Rolling now, ETA 4pm.");
  assert.equal(input.raw_ref, "SM00000000000000000000000000000002");
  assert.equal(input.received_at, "2026-01-10T13:20:00.000Z");
});

test("fromTwilioWebhook accepts URLSearchParams and plain objects", () => {
  const raw = fixture("twilio-inbound-sms.txt").toString("utf8");
  const fromParams = fromTwilioWebhook(new URLSearchParams(raw));
  const fromObject = fromTwilioWebhook({ MessageSid: "SM00000000000000000000000000000003", Body: "  Delivered, POD signed.  " });
  assert.equal(fromParams.text, "At receiver, no doors. Detention started 10:15.");
  assert.equal(fromParams.raw_ref, "SM00000000000000000000000000000001");
  assert.equal(fromObject.text, "Delivered, POD signed.");
  assert.equal(fromObject.source, "sms");
  assert.equal(fromObject.raw_ref, "SM00000000000000000000000000000003");
});

test("fromTwilioWebhook accepts SmsSid when MessageSid is absent", () => {
  const input = fromTwilioWebhook("SmsSid=SM00000000000000000000000000000004&Body=Stuck+in+traffic.");
  assert.equal(input.raw_ref, "SM00000000000000000000000000000004");
  assert.equal(input.text, "Stuck in traffic.");
});

test("fromTwilioWebhook rejects payloads without Body or MessageSid", () => {
  assert.throws(() => fromTwilioWebhook("MessageSid=SM00000000000000000000000000000005"), TypeError);
  assert.throws(() => fromTwilioWebhook("Body=No+message+id"), TypeError);
  assert.throws(() => fromTwilioWebhook(""), TypeError);
  assert.throws(() => fromTwilioWebhook(null), TypeError);
});
