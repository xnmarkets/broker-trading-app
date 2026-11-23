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
    intro: `XN Markets is a trading simulator for learning. ${SIMULATOR_NOTICE}`,
    sections: [
      {
        heading: "Your account",
        body: ["You sign in with your phone number. Keep access to your phone secure; you're responsible for activity on your account."],
      },
      {
        heading: "XN Markets Pro",
        body: ["Pro is a paid pass that unlocks app features such as performance analytics. It never adds virtual funds and has no cash value."],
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
      "We collect your phone number (to sign you in), your simulated trading activity, support messages and, if you buy Pro, payment status from Razorpay. We never see or store your card, UPI or bank details.",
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
        heading: "Digital delivery",
        body: ["Nothing is shipped. Pro is activated on your XN Markets account after Razorpay confirms your payment, normally within a few minutes. If it doesn't appear, contact us through Help & feedback."],
      },
      {
        heading: "Requesting a refund",
        body: [
          "If something went wrong with your purchase, contact us through Help & feedback within 7 days and we'll review it.",
          "Approved refunds go back to the original payment method through Razorpay, usually within 5–7 working days. A refund may end or shorten your Pro access.",
        ],
      },
    ],
  },
  "practice-trading": {
    slug: "practice-trading",
    title: "Practice trading only",
    intro: SIMULATOR_NOTICE,
    sections: [
      {
        heading: "Virtual accounts",
        body: [
          "The app has a main practice account and a separate Demo account, and you can switch between them in Settings. Both are part of the simulator.",
          "Trades on either account are not sent to any market, and balances on either account are virtual. They can't be bought, withdrawn, transferred out of the app or exchanged for money.",
        ],
      },
    ],
  },
};
