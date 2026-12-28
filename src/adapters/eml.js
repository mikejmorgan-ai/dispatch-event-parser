import { createHash } from "node:crypto";
import { parseMimeMessage } from "./mime.js";
import { htmlToText, stripQuotedAndSignature } from "./text.js";

/**
 * Input shape expected by the parser (see docs/EVENTS.md for the event output shape).
 *
 * @typedef {object} AdapterInput
 * @property {string} text Plain text of the message, with quoted replies and signatures removed.
 * @property {"email" | "sms"} source Channel the message arrived on.
 * @property {string} raw_ref Message id: the email Message-ID, or the Twilio MessageSid for SMS.
 * @property {string} received_at ISO 8601 timestamp of when the message was received.
 */

function messageId(value) {
  if (!value) {
    return null;
  }
  const match = /<([^<>\s]+)>/.exec(value);
  const id = (match ? match[1] : value).trim();
  return id || null;
}

function isoDate(value) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function inputToBytes(input) {
  if (typeof input === "string") {
    // A string is treated as message text and UTF-8 encoded; pass a Buffer for exact raw bytes.
    return Buffer.from(input, "utf8");
  }
  if (input instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(input));
  }
  return Buffer.from(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
}

/**
 * Turns a raw RFC 822 / MIME email (Buffer, Uint8Array, ArrayBuffer or raw string) into the
 * parser input shape. Multipart (including nested), quoted-printable, base64 and HTML-only
 * bodies are decoded; the text/plain alternative is preferred over text/html; quoted replies
 * and signatures are stripped.
 *
 * @param {Buffer | Uint8Array | ArrayBuffer | string} buffer
 * @returns {AdapterInput}
 */
export function fromEml(buffer) {
  const isString = typeof buffer === "string";
  if (!isString && !Buffer.isBuffer(buffer) && !ArrayBuffer.isView(buffer) && !(buffer instanceof ArrayBuffer)) {
    throw new TypeError("fromEml expects a Buffer, Uint8Array, ArrayBuffer or raw message string");
  }
  const rawBytes = inputToBytes(buffer);
  // latin1 maps each byte to one character, so MIME structure and transfer encodings stay intact.
  const raw = rawBytes.toString("latin1");

  const { headers, parts } = parseMimeMessage(raw);
  const plain = parts.find((part) => part.type === "plain" && part.text.trim()) || parts.find((part) => part.type === "plain");
  const html = parts.find((part) => part.type === "html" && part.text.trim());
  const body = plain ? plain.text : html ? htmlToText(html.text) : "";
  const text = stripQuotedAndSignature(body);

  const rawRef = messageId(headers["message-id"]) || `sha256:${createHash("sha256").update(rawBytes).digest("hex").slice(0, 16)}`;
  const receivedAt = isoDate(headers["date"]) || new Date().toISOString();

  return { text, source: "email", raw_ref: rawRef, received_at: receivedAt };
}
