function toFields(body) {
  if (body instanceof URLSearchParams) {
    return Object.fromEntries(body.entries());
  }
  if (typeof body === "string") {
    const trimmed = body.trim();
    if (trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new TypeError("fromTwilioWebhook expects a Twilio SMS payload object");
      }
      return parsed;
    }
    return Object.fromEntries(new URLSearchParams(body).entries());
  }
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body;
  }
  throw new TypeError("fromTwilioWebhook expects a form-encoded string, URLSearchParams or plain object");
}

function pick(fields, names) {
  for (const name of names) {
    if (typeof fields[name] === "string") {
      return fields[name];
    }
  }
  return undefined;
}

function isoDate(value) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Maps an inbound Twilio SMS webhook payload to the parser input shape.
 * Twilio posts x-www-form-urlencoded fields (MessageSid, Body, From, To, ...); a parsed
 * URLSearchParams, a plain object or a JSON string of those fields works too.
 *
 * @param {string | URLSearchParams | Record<string, unknown>} body
 * @returns {import("./eml.js").AdapterInput}
 */
export function fromTwilioWebhook(body) {
  const fields = toFields(body);
  const text = pick(fields, ["Body", "body"]);
  if (text === undefined) {
    throw new TypeError("Twilio inbound SMS payload is missing Body");
  }
  const sid = pick(fields, ["MessageSid", "SmsMessageSid", "SmsSid", "message_sid"]);
  if (sid === undefined || !sid.trim()) {
    throw new TypeError("Twilio inbound SMS payload is missing MessageSid");
  }
  const receivedAt = isoDate(pick(fields, ["DateCreated", "DateSent", "date_created", "received_at"])) || new Date().toISOString();
  return { text: text.trim(), source: "sms", raw_ref: sid.trim(), received_at: receivedAt };
}
