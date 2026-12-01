import crypto from "node:crypto";

// Minimal pure-Node ASN.1 DER X.509 v3 self-signed certificate generator for loopback HTTPS lab.
function derLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let v = len;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derSeq(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(val: number | Buffer): Buffer {
  let buf = typeof val === "number" ? Buffer.from([val]) : val;
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]);
  return derTag(0x02, buf);
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const stack = [v & 0x7f];
    while (v >= 0x80) {
      v >>= 7;
      stack.unshift((v & 0x7f) | 0x80);
    }
    out.push(...stack);
  }
  return derTag(0x06, Buffer.from(out));
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
}

export function createSelfSignedLoopbackCert(): { key: string; cert: string } {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const spkiDer = publicKey.export({ type: "spki", format: "der" });

  // sha256WithRSAEncryption OID 1.2.840.113549.1.1.11
  const algId = derSeq(
    derOid("1.2.840.113549.1.1.11"),
    Buffer.from([0x05, 0x00]),
  );
  const name = derSeq(
    derSet(
      derSeq(derOid("2.5.4.3"), derTag(0x0c, Buffer.from("localhost", "utf8"))),
    ),
  );
  const now = new Date();
  const later = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  // SAN extension (OID 2.5.29.17): DNS:localhost, IP:127.0.0.1
  const sanValue = derSeq(
    derTag(0x82, Buffer.from("localhost", "ascii")),
    derTag(0x87, Buffer.from([127, 0, 0, 1])),
  );
  const extensions = derTag(
    0xa3,
    derSeq(derSeq(derOid("2.5.29.17"), derTag(0x04, sanValue))),
  );

  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) | 0x40;

  const tbsCert = derSeq(
    derTag(0xa0, derInt(2)), // v3
    derInt(serial),
    algId,
    name,
    derSeq(derUtcTime(now), derUtcTime(later)),
    name,
    spkiDer,
    extensions,
  );

  const sig = crypto.createSign("sha256").update(tbsCert).sign(privateKey);
  const certDer = derSeq(tbsCert, algId, derBitString(sig));
  const b64 =
    certDer
      .toString("base64")
      .match(/.{1,64}/g)
      ?.join("\n") ?? "";
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;

  return { key: keyPem, cert: certPem };
}
