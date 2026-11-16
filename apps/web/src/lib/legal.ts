/**
 * Placeholder legal copy. These are starting drafts so the pages are not empty — have them
 * reviewed and replaced by your counsel before launch, and fill in the entity details.
 */
export type LegalDoc = {
  slug: string;
  title: string;
  updated: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
};

export const legalDocs: Record<string, LegalDoc> = {
  terms: {
    slug: "terms",
    title: "Terms & Conditions",
    updated: "16 November 2026",
    intro:
      "These terms govern your use of the XN Markets app and this website. By downloading the app or opening an account you agree to them.",
    sections: [
      {
        heading: "1. Eligibility",
        body: [
          "You must be at least 18 years old and legally able to enter a binding contract in your country of residence.",
          "We may decline or close an account where we are not permitted to offer our services, or where verification cannot be completed.",
        ],
      },
      {
        heading: "2. Your account",
        body: [
          "You are responsible for keeping your login credentials and device secure. Activity carried out through your account is treated as yours.",
          "You must give accurate information during registration and verification and keep it up to date.",
        ],
      },
      {
        heading: "3. Trading",
        body: [
          "Orders are executed at the prices available at the time of execution. Prices may move between the moment you submit an order and the moment it fills.",
          "Leverage, margin requirements, spreads, commission and swap are shown in the app and may change with market conditions.",
          "We may close positions where margin requirements are not met.",
        ],
      },
      {
        heading: "4. Deposits and withdrawals",
        body: [
          "Funding and withdrawals are subject to verification checks and the limits published in the app.",
          "Withdrawals are returned to the source of funds where required by law.",
        ],
      },
      {
        heading: "5. Availability",
        body: [
          "We aim to keep the service available at all times but do not guarantee uninterrupted access. Maintenance, market closures and events outside our control may interrupt trading.",
        ],
      },
      {
        heading: "6. Changes",
        body: [
          "We may update these terms. Material changes will be notified in the app or by email before they take effect.",
        ],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    title: "Privacy Policy",
    updated: "16 November 2026",
    intro:
      "This policy explains what personal data XN Markets collects, why we collect it, and the choices you have.",
    sections: [
      {
        heading: "1. What we collect",
        body: [
          "Account data: your name, email address, date of birth, address and country of residence.",
          "Verification data: identity documents and proof of address you upload, which we are legally required to collect and retain.",
          "Usage data: device information, app version and diagnostic logs used to keep the service working.",
          "Trading data: your orders, positions, balances and transactions.",
        ],
      },
      {
        heading: "2. Why we use it",
        body: [
          "To open and operate your account, execute and settle trades, and process deposits and withdrawals.",
          "To meet our legal obligations, including identity verification, anti-money-laundering checks and record keeping.",
          "To provide support, prevent fraud and improve the app.",
        ],
      },
      {
        heading: "3. Sharing",
        body: [
          "We share data with the service providers that run our infrastructure, verification and payment processing, under contract and only as needed.",
          "We disclose data to regulators and law enforcement where we are legally required to.",
          "We do not sell your personal data.",
        ],
      },
      {
        heading: "4. Retention",
        body: [
          "We keep account and transaction records for as long as the law requires after your account closes, and delete or anonymise data once that period ends.",
        ],
      },
      {
        heading: "5. Your rights",
        body: [
          "Depending on where you live you may request access to your data, correction of it, or its deletion where we are not required to retain it.",
          "To make a request, write to us using the contact address on the help page.",
        ],
      },
    ],
  },
  risk: {
    slug: "risk",
    title: "Risk Disclosure",
    updated: "16 November 2026",
    intro:
      "Trading leveraged products is high risk. Read this before you open an account, and do not trade with money you cannot afford to lose.",
    sections: [
      {
        heading: "1. Leverage works both ways",
        body: [
          "Leverage multiplies both profits and losses. A small move against your position can wipe out a large share of your capital, and losses can exceed your initial deposit.",
        ],
      },
      {
        heading: "2. Market risk",
        body: [
          "Prices can move sharply and without warning, especially around economic news, at market open and at the daily rollover.",
          "Spreads widen in volatile conditions, and the price you receive may differ from the price you saw when you placed an order.",
        ],
      },
      {
        heading: "3. Margin and liquidation",
        body: [
          "If your equity falls below the required margin, open positions may be closed automatically without further notice, crystallising your loss.",
        ],
      },
      {
        heading: "4. Overnight and funding costs",
        body: [
          "Positions held past the daily rollover may be charged swap. Over time these costs can meaningfully reduce the return on a position.",
        ],
      },
      {
        heading: "5. No advice",
        body: [
          "Nothing in the app or on this site is investment advice or a recommendation to trade any instrument. Past performance does not predict future results.",
          "If you are unsure whether these products are right for you, seek independent financial advice.",
        ],
      },
    ],
  },
};
