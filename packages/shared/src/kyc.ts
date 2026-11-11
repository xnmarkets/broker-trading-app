// KYC (identity verification): the option lists the app shows, the server validates against and the
// admin site labels. Stored values are the codes; labels can change freely.

export type KycStatus = 'none' | 'pending' | 'approved' | 'rejected';

export const KYC_STATUS_LABEL: Record<KycStatus, string> = {
  none: 'Not started',
  pending: 'Under review',
  approved: 'Verified',
  rejected: 'Rejected',
};

type Options = readonly { value: string; label: string }[];

export const KYC_GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
] as const satisfies Options;

export const KYC_EMPLOYMENT_STATUSES = [
  { value: 'employed', label: 'Salaried employee' },
  { value: 'self_employed', label: 'Self-employed / professional' },
  { value: 'business', label: 'Business owner' },
  { value: 'student', label: 'Student' },
  { value: 'retired', label: 'Retired' },
  { value: 'homemaker', label: 'Homemaker' },
  { value: 'unemployed', label: 'Not employed' },
] as const satisfies Options;

export const KYC_OCCUPATIONS = [
  { value: 'it_software', label: 'IT / software' },
  { value: 'engineering', label: 'Engineering' },
  { value: 'finance_banking', label: 'Finance / banking' },
  { value: 'accounting', label: 'Accounting / audit' },
  { value: 'healthcare', label: 'Healthcare' },
  { value: 'education', label: 'Education' },
  { value: 'legal', label: 'Legal' },
  { value: 'government', label: 'Government / public sector' },
  { value: 'defence', label: 'Defence / police' },
  { value: 'sales_marketing', label: 'Sales / marketing' },
  { value: 'trading_business', label: 'Trading / business' },
  { value: 'manufacturing', label: 'Manufacturing' },
  { value: 'agriculture', label: 'Agriculture' },
  { value: 'real_estate', label: 'Real estate' },
  { value: 'media', label: 'Media / arts' },
  { value: 'hospitality', label: 'Hospitality / travel' },
  { value: 'transport', label: 'Transport / logistics' },
  { value: 'student', label: 'Student' },
  { value: 'retired', label: 'Retired' },
  { value: 'other', label: 'Other' },
] as const satisfies Options;

export const KYC_FUND_SOURCES = [
  { value: 'salary', label: 'Salary' },
  { value: 'business', label: 'Business income' },
  { value: 'savings', label: 'Savings' },
  { value: 'investments', label: 'Investments' },
  { value: 'pension', label: 'Pension' },
  { value: 'inheritance', label: 'Inheritance / gift' },
  { value: 'other', label: 'Other' },
] as const satisfies Options;

export const KYC_INCOME_RANGES = [
  { value: 'lt_10k', label: 'Under $10,000' },
  { value: '10k_25k', label: '$10,000 – $25,000' },
  { value: '25k_50k', label: '$25,000 – $50,000' },
  { value: '50k_100k', label: '$50,000 – $100,000' },
  { value: '100k_250k', label: '$100,000 – $250,000' },
  { value: 'gt_250k', label: 'Over $250,000' },
] as const satisfies Options;

export type KycIdType = 'aadhaar' | 'passport' | 'pan' | 'driving_licence';

/** `back`: whether the back side must be uploaded too. */
export const KYC_ID_TYPES: readonly { value: KycIdType; label: string; back: boolean }[] = [
  { value: 'aadhaar', label: 'Aadhaar / National ID', back: true },
  { value: 'passport', label: 'Passport', back: true },
  { value: 'pan', label: 'PAN Card', back: false },
  { value: 'driving_licence', label: 'Driving Licence', back: true },
];

export const KYC_ADDRESS_DOCS = [
  { value: 'utility_bill', label: 'Utility bill (last 3 months)' },
  { value: 'bank_statement', label: 'Bank statement (last 3 months)' },
  { value: 'aadhaar', label: 'Aadhaar card' },
  { value: 'passport', label: 'Passport' },
  { value: 'driving_licence', label: 'Driving licence' },
  { value: 'voter_id', label: 'Voter ID' },
  { value: 'rental_agreement', label: 'Rental agreement' },
] as const satisfies Options;

export const KYC_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const KYC_FILE_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const;

export const COUNTRIES = [
  'India', 'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan',
  'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bhutan', 'Bolivia',
  'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cambodia', 'Cameroon',
  'Canada', 'Chad', 'Chile', 'China', 'Colombia', 'Costa Rica', 'Croatia', 'Cuba', 'Cyprus', 'Czechia', 'Denmark', 'Djibouti',
  'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Estonia', 'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France',
  'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Guatemala', 'Guinea', 'Guyana', 'Haiti', 'Honduras', 'Hong Kong',
  'Hungary', 'Iceland', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Ivory Coast', 'Jamaica', 'Japan', 'Jordan',
  'Kazakhstan', 'Kenya', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein',
  'Lithuania', 'Luxembourg', 'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta', 'Mauritius', 'Mexico', 'Moldova',
  'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nepal', 'Netherlands', 'New Zealand',
  'Nicaragua', 'Niger', 'Nigeria', 'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Palestine', 'Panama', 'Papua New Guinea',
  'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'Saudi Arabia', 'Senegal',
  'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Somalia', 'South Africa', 'South Korea',
  'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand',
  'Togo', 'Trinidad and Tobago', 'Tunisia', 'Turkey', 'Turkmenistan', 'Uganda', 'Ukraine', 'United Arab Emirates',
  'United Kingdom', 'United States', 'Uruguay', 'Uzbekistan', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe',
] as const;

/** Label for a stored code, or the code itself when it's not in the list. */
export const kycLabel = (options: readonly { value: string; label: string }[], value: string | null | undefined): string =>
  options.find((o) => o.value === value)?.label ?? value ?? '—';

export const isKycOption = (options: readonly { value: string }[], value: string) => options.some((o) => o.value === value);

/** The answers on the KYC form. Option fields hold codes from the lists above. */
export interface KycDetails {
  fullName: string;
  /** YYYY-MM-DD. */
  dateOfBirth: string;
  gender: string;
  nationality: string;
  country: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  employmentStatus: string;
  occupation: string;
  sourceOfFunds: string;
  annualIncome: string;
  idType: KycIdType;
  addressDocType: string;
}

export const KYC_STEPS = ['personal', 'contact', 'employment', 'identity', 'address'] as const;
export type KycStep = (typeof KYC_STEPS)[number];

/** Trims and canonicalises what the user typed (the server stores this form). */
export function normalizeKycDetails<T extends KycDetails>(d: T): T {
  const t = (s: string) => s.trim().replace(/\s+/g, ' ');
  return {
    ...d,
    fullName: t(d.fullName),
    email: d.email.trim().toLowerCase(),
    phone: d.phone.replace(/[\s-]/g, ''),
    address: t(d.address),
    city: t(d.city),
    state: t(d.state),
    postalCode: d.postalCode.trim().toUpperCase(),
  };
}

const inList = (list: readonly string[], v: string) => list.includes(v);

/**
 * The first problem with one step of the (normalized) form, or null. The app checks each step as
 * the user continues; the server runs every step on submit.
 */
export function validateKycStep(step: KycStep, d: KycDetails, now: number): string | null {
  switch (step) {
    case 'personal': {
      if (d.fullName.length < 3 || d.fullName.length > 100 || !/^[\p{L}][\p{L} .'-]*$/u.test(d.fullName)) {
        return 'Enter your full name as it appears on your ID.';
      }
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.dateOfBirth);
      const dob = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
      if (!m || Number.isNaN(dob) || new Date(dob).toISOString().slice(0, 10) !== d.dateOfBirth) return 'Enter a valid date of birth.';
      const today = new Date(now);
      if (dob > Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate())) return 'You must be at least 18 years old.';
      if (dob < Date.UTC(today.getUTCFullYear() - 120, 0, 1)) return 'Enter a valid date of birth.';
      if (!isKycOption(KYC_GENDERS, d.gender)) return 'Select your gender.';
      if (!inList(COUNTRIES, d.nationality)) return 'Select your nationality.';
      if (!inList(COUNTRIES, d.country)) return 'Select your country of residence.';
      return null;
    }
    case 'contact': {
      if (d.email.length > 120 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return 'Enter a valid email address.';
      if (!/^\+?\d{8,15}$/.test(d.phone)) return 'Enter a valid mobile number.';
      if (d.address.length < 5 || d.address.length > 300) return 'Enter your full residential address.';
      if (d.city.length < 2 || d.city.length > 80) return 'Enter your city.';
      const india = d.country === 'India';
      if (india ? !inList(INDIAN_STATES, d.state) : d.state.length < 2 || d.state.length > 80) return 'Select your state.';
      if (india ? !/^[1-9]\d{5}$/.test(d.postalCode) : !/^[A-Z0-9][A-Z0-9 -]{1,9}$/.test(d.postalCode)) return 'Enter a valid postal code.';
      return null;
    }
    case 'employment':
      if (!isKycOption(KYC_EMPLOYMENT_STATUSES, d.employmentStatus)) return 'Select your employment status.';
      if (!isKycOption(KYC_OCCUPATIONS, d.occupation)) return 'Select your occupation.';
      if (!isKycOption(KYC_FUND_SOURCES, d.sourceOfFunds)) return 'Select your source of funds.';
      if (!isKycOption(KYC_INCOME_RANGES, d.annualIncome)) return 'Select your annual income.';
      return null;
    case 'identity':
      return KYC_ID_TYPES.some((t) => t.value === d.idType) ? null : 'Select an ID type.';
    case 'address':
      return isKycOption(KYC_ADDRESS_DOCS, d.addressDocType) ? null : 'Select a proof of address document.';
  }
}

export function validateKycDetails(d: KycDetails, now: number): string | null {
  for (const s of KYC_STEPS) {
    const e = validateKycStep(s, d, now);
    if (e) return e;
  }
  return null;
}
