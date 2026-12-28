// Input adapters: raw inbound messages in, parser input shape out.
// Both functions return { text, source, raw_ref, received_at }.

export { fromEml } from "./eml.js";
export { fromTwilioWebhook } from "./twilio.js";
