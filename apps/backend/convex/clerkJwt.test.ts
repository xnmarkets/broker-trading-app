import { describe, expect, it } from "vitest";
import { verifyRs256 } from "./lib/clerkJwt";

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

async function keyPair(kid: string) {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid };
  const sign = async (claims: object, header: object = { alg: "RS256", kid }) => {
    const data = `${enc(header)}.${enc(claims)}`;
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString("base64url")}`;
  };
  return { jwk, sign };
}

describe("verifyRs256 (Clerk session token check)", () => {
  const now = 1_800_000_000_000;
  const claims = { iss: "https://clerk.test", sub: "user_alice", iat: now / 1000, exp: now / 1000 + 60, fva: [2, -1] };

  it("accepts a token signed by a published key and returns its claims", async () => {
    const k = await keyPair("k1");
    expect(await verifyRs256(await k.sign(claims), [k.jwk], now)).toMatchObject({ sub: "user_alice", fva: [2, -1] });
  });

  it("rejects tampered claims, unknown keys, other algorithms and expired tokens", async () => {
    const k = await keyPair("k1");
    const other = await keyPair("k1");
    const good = await k.sign(claims);
    const [h, , s] = good.split(".");
    expect(await verifyRs256(`${h}.${enc({ ...claims, fva: [0, -1] })}.${s}`, [k.jwk], now)).toBeNull();
    expect(await verifyRs256(good, [other.jwk], now)).toBeNull();
    expect(await verifyRs256(good, [{ ...k.jwk, kid: "k2" }], now)).toBeNull();
    expect(await verifyRs256(await k.sign(claims, { alg: "none", kid: "k1" }), [k.jwk], now)).toBeNull();
    expect(await verifyRs256(good, [k.jwk], now + 120_000)).toBeNull();
    expect(await verifyRs256("not.a.jwt", [k.jwk], now)).toBeNull();
  });
});
