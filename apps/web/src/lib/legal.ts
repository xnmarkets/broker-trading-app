import { SIMULATOR_NOTICE } from "./site";

/**
 * Website copies of the app's legal documents. Source of truth: the version-0 defaults in
 * apps/backend/convex/lib/legal.ts. If an admin publishes a newer version (Admin → Content →
 * Legal), update these to match.
 */
export type LegalDoc = {
  slug: string;
  title: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
};

export const legalDocs: Record<string, LegalDoc> = {
  terms: {
    slug: "terms",
    title: "Terms of use",
    intro: SIMULATOR_NOTICE,
    sections: [
      {
        heading: "Your account",
        body: ["You sign in with your email or Google account. Keep access to it secure; you're responsible for activity on your account."],
      },
      {
        heading: "XN Markets Pro",
        body: ["Pro is a paid pass that unlocks app features such as performance analytics. It does not add funds to your account."],
      },
      {
        heading: "Fair use",
        body: ["Don't misuse the app, try to break it, or use it for anything unlawful. We may block accounts that do."],
      },
      {
        heading: "Changes",
        body: ["We may update these terms. When we do, the app will ask you to accept the new version."],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    title: "Privacy policy",
    intro:
      "We collect your phone number (to sign you in), your trading activity, support messages and, if you pay, the UPI transaction reference (UTR) you give us. Payments go directly to our UPI ID; we never see or store your UPI PIN or bank details.",
    sections: [
      {
        heading: "How we use it",
        body: ["We use this data to run the app, keep it secure and answer support requests."],
      },
      {
        heading: "Your choices",
        body: ["You can ask for a copy of your data or for it to be erased through Help & feedback in the app."],
      },
    ],
  },
  refund: {
    slug: "refund",
    title: "Refund policy",
    intro: "XN Markets Pro is a digital pass.",
    sections: [
      {
        heading: "Requesting a refund",
        body: [
          "If something went wrong with your purchase, contact us through Help & feedback within 7 days and we'll review it.",
          "Approved refunds are sent back over UPI to the account you paid from, usually within 5–7 working days. A refund may end or shorten your Pro access.",
        ],
      },
    ],
  },
  "practice-trading": {
    slug: "practice-trading",
    title: "Risk warning",
    intro: SIMULATOR_NOTICE,
    sections: [
      {
        heading: "Live and Demo accounts",
        body: [
          "The app gives you a Live account and a separate Demo account, and you can switch between them in Settings. Live is your main account, where deposits, transfers, identity verification and Pro are available. Demo is a free practice sandbox where those features are turned off.",
        ],
      },
    ],
  },
};
