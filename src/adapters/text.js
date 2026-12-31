// Plain text helpers shared by the input adapters: HTML to text, and removal of quoted replies and signatures.

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  bull: "\u2022",
  middot: "\u00b7",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
};

export function decodeEntities(text) {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    const name = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
  });
}

export function htmlToText(html) {
  let text = String(html);
  text = text.replace(/<!--[\s\S]*?-->/g, "");
  text = text.replace(/<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  // Drop quoted history wrapped in <blockquote>, innermost first so nested quotes go too.
  let previous;
  do {
    previous = text;
    text = text.replace(/<blockquote\b[^>]*>(?:(?!<blockquote\b)[\s\S])*?<\/blockquote\s*>/gi, "\n");
  } while (text !== previous);
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<hr\b[^>]*>/gi, "\n");
  text = text.replace(/<li\b[^>]*>/gi, "\n");
  text = text.replace(/<\/(td|th)\s*>/gi, " ");
  text = text.replace(/<\/(p|div|li|tr|h[1-6]|section|article|table|ul|ol)\s*>/gi, "\n");
  text = text.replace(/<(p|div|tr|h[1-6]|section|article|table|ul|ol)\b[^>]*>/gi, "\n");
  // Tag pattern tolerates ">" inside quoted attribute values.
  text = text.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, "");
  text = decodeEntities(text);
  text = text.replace(/[ \t\f\v\u00a0]+/g, " ");
  text = text.replace(/ *\n */g, "\n");
  text = text.replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

const SIGNATURE_LINE = /^(?:sent from my (?:iphone|ipad|ipod|android|phone|mobile|samsung|pixel|blackberry|windows phone|huawei|lg|motorola|galaxy).*|sent from (?:yahoo mail|outlook|mail for windows|the samsung galaxy).*|get outlook for (?:ios|android|macos|windows).*)$/i;

function isSignatureDelimiter(line) {
  return /^--\s*$/.test(line) || SIGNATURE_LINE.test(line);
}

function isQuoteStart(lines, index) {
  const line = lines[index].trim();
  if (line.startsWith(">")) {
    return true;
  }
  if (/^-{2,}\s*original message\s*-{2,}$/i.test(line)) {
    return true;
  }
  if (/^begin forwarded message:\s*$/i.test(line)) {
    return true;
  }
  // Gmail and Apple Mail reply header, which may wrap over up to three lines.
  if (/^on\s/i.test(line)) {
    const last = Math.min(index + 3, lines.length);
    for (let i = index; i < last; i++) {
      if (/wrote:\s*$/i.test(lines[i].trim())) {
        return true;
      }
    }
  }
  // Outlook separator line followed by the original header block.
  if (/^_{10,}$/.test(line)) {
    const next = (lines[index + 1] || "").trim();
    if (/^(?:from|sent):\s/i.test(next)) {
      return true;
    }
  }
  // Outlook header block without a separator: From, Sent, To, Subject.
  if (/^from:\s/i.test(line)) {
    const window = lines.slice(index, index + 5).map((entry) => entry.trim());
    const hasSent = window.some((entry) => /^sent:\s/i.test(entry));
    const hasRecipient = window.some((entry) => /^(?:to|subject):\s/i.test(entry));
    if (hasSent && hasRecipient) {
      return true;
    }
  }
  return false;
}

// Removes everything from the first signature delimiter or quoted reply header onward.
export function stripQuotedAndSignature(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (isSignatureDelimiter(lines[i].trim()) || isQuoteStart(lines, i)) {
      cut = i;
      break;
    }
  }
  return lines
    .slice(0, cut)
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
