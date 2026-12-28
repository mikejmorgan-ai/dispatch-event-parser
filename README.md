# dispatch-event-parser

Open-source parsing for the shipment updates that land in a dispatcher's inbox and text thread every day ("loaded, rolling to Dallas, ETA 4pm", "stuck at receiver, no doors"), turned into structured events a TMS or dashboard can use.

> **Status:** early. Each piece is being built as a funded bounty on [openbounty.ai](https://openbounty.ai). Payments are in mock mode during the openbounty MVP.

## Getting started

Requirements: Node 22+.

```bash
git clone https://github.com/mikejmorgan-ai/dispatch-event-parser
cd dispatch-event-parser
npm test
```

Draft event list: [docs/EVENTS.md](docs/EVENTS.md).

## Input adapters

`src/adapters/` turns raw inbound messages into the parser input shape
`{ text, source, raw_ref, received_at }`.

```js
import { readFileSync } from "node:fs";
import { fromEml, fromTwilioWebhook } from "./src/adapters/index.js";

const email = fromEml(readFileSync("message.eml"));
// { text, source: "email", raw_ref: "<Message-ID>", received_at: "2026-01-05T14:02:00.000Z" }

const sms = fromTwilioWebhook("MessageSid=SM...&Body=At+receiver%2C+no+doors.");
// { text: "At receiver, no doors.", source: "sms", raw_ref: "SM...", received_at: "..." }
```

`fromEml` decodes multipart (including nested), quoted-printable, base64 and HTML-only
bodies, prefers `text/plain` over `text/html`, and strips quoted replies and signatures.
`raw_ref` is the email `Message-ID`, or a `sha256:` content hash when that header is missing.

`fromTwilioWebhook` accepts the raw `application/x-www-form-urlencoded` webhook body, a
`URLSearchParams`, a plain object or a JSON string of Twilio fields, and uses `MessageSid`
as `raw_ref`. `received_at` comes from `DateCreated` when present, otherwise the time the
webhook is handled.

## Roadmap

| Piece | Issue |
|---|---|
| Event JSON Schema and validator | #1 |
| Labeled synthetic message corpus | #2 |
| Rules-based parser with confidence | #3 |
| Email (.eml) and SMS webhook input adapters | #4 |
| CLI and accuracy report | #5 |

## Privacy

The repo contains only synthetic messages. Never commit real driver, broker or customer messages.

## License

MIT © 2026 AI Venture Holdings LLC. All rights reserved by AIVH LLC except as granted by the MIT License.
