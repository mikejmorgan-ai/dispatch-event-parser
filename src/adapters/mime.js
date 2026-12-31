// Minimal MIME reader for plain text and HTML email bodies. No dependencies, no network.

export function decodeQuotedPrintable(binary) {
  const bytes = [];
  for (let i = 0; i < binary.length; i++) {
    const ch = binary[i];
    if (ch === "=") {
      // Soft line break: "=" at the end of a line joins it with the next line.
      if (binary[i + 1] === "\r" && binary[i + 2] === "\n") {
        i += 2;
        continue;
      }
      if (binary[i + 1] === "\n") {
        i += 1;
        continue;
      }
      const hex = binary.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(ch.charCodeAt(0) & 0xff);
  }
  return Buffer.from(bytes);
}

export function decodeBase64(text) {
  return Buffer.from(text.replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
}

export function decodeCharset(bytes, charset) {
  const label = (charset || "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(label, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
}

export function parseHeaders(block) {
  const headers = {};
  let current = null;
  for (const line of block.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && current) {
      headers[current] += " " + line.trim();
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) {
      current = null;
      continue;
    }
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (!Object.prototype.hasOwnProperty.call(headers, name)) {
      headers[name] = value;
    }
    current = name;
  }
  return headers;
}

function splitParams(value) {
  const segments = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inQuotes) {
      if (ch === "\\" && i + 1 < value.length) {
        current += ch + value[++i];
        continue;
      }
      if (ch === '"') {
        inQuotes = false;
      }
      current += ch;
    } else if (ch === '"') {
      inQuotes = true;
      current += ch;
    } else if (ch === ";") {
      segments.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  segments.push(current);
  return segments;
}

export function parseContentType(value, fallback = "text/plain") {
  const result = { type: fallback, params: {} };
  if (!value) {
    return result;
  }
  const segments = splitParams(value);
  const mime = segments.shift().trim().toLowerCase();
  if (mime.includes("/")) {
    result.type = mime;
  }
  for (const segment of segments) {
    const eq = segment.indexOf("=");
    if (eq < 0) {
      continue;
    }
    const key = segment.slice(0, eq).trim().toLowerCase();
    let val = segment.slice(eq + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1).replace(/\\(.)/g, "$1");
    }
    if (key) {
      result.params[key] = val;
    }
  }
  return result;
}

function splitHeaderBody(message) {
  const match = /\r?\n\r?\n/.exec(message);
  if (!match) {
    return { headerBlock: "", body: message };
  }
  return {
    headerBlock: message.slice(0, match.index),
    body: message.slice(match.index + match[0].length),
  };
}

function splitMultipart(body, boundary) {
  const open = "--" + boundary;
  const close = open + "--";
  const parts = [];
  let current = null;
  for (const line of body.split("\n")) {
    const candidate = line.replace(/[ \t]+$/, "");
    if (candidate === open || candidate === close) {
      if (current) {
        parts.push(current.join("\n"));
      }
      current = null;
      if (candidate === close) {
        break;
      }
      current = [];
      continue;
    }
    if (current) {
      current.push(line);
    }
  }
  if (current) {
    parts.push(current.join("\n"));
  }
  return parts;
}

function decodeTransfer(body, encodingHeader) {
  const encoding = (encodingHeader || "7bit").trim().toLowerCase();
  if (encoding === "base64") {
    return decodeBase64(body);
  }
  if (encoding === "quoted-printable") {
    return decodeQuotedPrintable(body);
  }
  return Buffer.from(body, "latin1");
}

function isAttachment(headers) {
  const disposition = (headers["content-disposition"] || "").split(";")[0].trim().toLowerCase();
  return disposition === "attachment";
}

function collectLeafParts(headers, body, parts) {
  if (isAttachment(headers)) {
    return;
  }
  const contentType = parseContentType(headers["content-type"]);
  if (contentType.type.startsWith("multipart/")) {
    const boundary = contentType.params.boundary;
    if (!boundary) {
      return;
    }
    for (const rawPart of splitMultipart(body, boundary)) {
      const { headerBlock, body: partBody } = splitHeaderBody(rawPart);
      collectLeafParts(parseHeaders(headerBlock), partBody, parts);
    }
    return;
  }
  if (contentType.type !== "text/plain" && contentType.type !== "text/html") {
    return;
  }
  const bytes = decodeTransfer(body, headers["content-transfer-encoding"]);
  const text = decodeCharset(bytes, contentType.params.charset);
  parts.push({ type: contentType.type === "text/html" ? "html" : "plain", text });
}

// Returns the message headers and every text/plain and text/html leaf part in document order.
export function parseMimeMessage(rawMessage) {
  const message = String(rawMessage).replace(/\r\n?/g, "\n");
  const { headerBlock, body } = splitHeaderBody(message);
  const headers = parseHeaders(headerBlock);
  const parts = [];
  collectLeafParts(headers, body, parts);
  return { headers, parts };
}
