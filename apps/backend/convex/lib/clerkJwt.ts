// Verifies a Clerk-signed session token (RS256) with Web Crypto, against the issuer's published keys
// (<issuer>/.well-known/jwks.json). Used by stepUp.confirm to read the `fva` claim, which Convex
// doesn't expose on ctx.auth.

export type ClerkClaims = { iss?: string; sub?: string; exp?: number; nbf?: number; iat?: number; fva?: unknown };

type Jwk = JsonWebKey & { kid?: string };

/** Clock skew allowed on exp / nbf, in seconds. */
const SKEW_S = 10;

const b64urlBytes = (s: string): Uint8Array<ArrayBuffer> => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const b64urlJson = (s: string): unknown => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

/**
 * The token's claims if it is signed by one of `keys` with RS256 and is within its validity
 * window at `nowMs`; otherwise null. Never throws on bad input.
 */
export async function verifyRs256(token: string, keys: Jwk[], nowMs: number): Promise<ClerkClaims | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [h, p, sig] = parts as [string, string, string];
    const header = b64urlJson(h) as { alg?: string; kid?: string };
    if (header.alg !== "RS256") return null;
    const jwk = keys.find((k) => k.kid === header.kid && (k.kty ?? "RSA") === "RSA");
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) return null;
    const claims = b64urlJson(p) as ClerkClaims;
    const now = nowMs / 1000;
    if (typeof claims.exp !== "number" || claims.exp + SKEW_S < now) return null;
    if (typeof claims.nbf === "number" && claims.nbf - SKEW_S > now) return null;
    return claims;
  } catch {
    return null;
  }
}

/** Fetches the issuer's signing keys and verifies `token` with them. */
export async function verifyClerkToken(token: string, issuer: string): Promise<ClerkClaims | null> {
  const res = await fetch(`${issuer.replace(/\/+$/, "")}/.well-known/jwks.json`);
  if (!res.ok) return null;
  const { keys } = (await res.json()) as { keys?: Jwk[] };
  return verifyRs256(token, keys ?? [], Date.now());
}
