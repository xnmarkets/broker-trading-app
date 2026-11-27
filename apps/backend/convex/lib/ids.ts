// Display helpers shared by the backend: IST days, masked phones.

const IST_OFFSET_MS = 5.5 * 3600_000;
export const DAY_MS = 86_400_000;

/** "2026-10-14" for the IST calendar day containing `ms`. */
export const istDay = (ms: number): string => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

/** UTC ms of 00:00 IST on the given IST day. */
export const istDayStart = (day: string): number => Date.parse(`${day}T00:00:00.000Z`) - IST_OFFSET_MS;

/** "+91 98•••••210": country code, first two and last three digits. */
export function maskPhone(phone: string | undefined | null): string {
  if (!phone) return "—";
  const m = phone.replace(/[^\d+]/g, "").match(/^(\+\d{1,3}?)(\d{10})$/);
  if (m) return `${m[1]} ${m[2]!.slice(0, 2)}•••••${m[2]!.slice(-3)}`;
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 5) return "•••••";
  return `${phone.slice(0, 3)}•••••${digits.slice(-3)}`;
}

/** "ja•••@gmail.com": first two letters of the name, then the domain. */
export function maskEmail(email: string | undefined | null): string {
  if (!email) return "—";
  const at = email.indexOf("@");
  if (at < 0) return "•••••";
  return `${email.slice(0, Math.min(2, at))}•••${email.slice(at)}`;
}

/** Clerk user id (the token's subject) from a tokenIdentifier "issuer|user_…". */
export const clerkIdOf = (owner: string | undefined): string | null => {
  if (!owner) return null;
  const i = owner.lastIndexOf("|");
  return i >= 0 ? owner.slice(i + 1) : null;
};

/** Text the admin search index matches: account number, phone digits (with and without +91), Clerk id. */
export function searchTextOf(a: { number: string; phone?: string; owner?: string }): string {
  const digits = (a.phone ?? "").replace(/\D/g, "");
  const local = digits.length > 10 ? digits.slice(-10) : digits;
  return [a.number, digits, local, clerkIdOf(a.owner) ?? ""].filter(Boolean).join(" ");
}
