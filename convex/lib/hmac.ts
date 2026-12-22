const encoder = new TextEncoder();

const importKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function sign(secret: string, body: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await importKey(secret), encoder.encode(body));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** crypto.subtle.verify compares in constant time. */
export async function verify(secret: string, body: string, signature: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16));
  return await crypto.subtle.verify("HMAC", await importKey(secret), bytes, encoder.encode(body));
}
