import { useUser } from '@clerk/expo';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Id } from '@protrade/backend/convex/_generated/dataModel';
import {
  COUNTRIES,
  INDIAN_STATES,
  KYC_ADDRESS_DOCS,
  KYC_EMPLOYMENT_STATUSES,
  KYC_FUND_SOURCES,
  KYC_GENDERS,
  KYC_ID_TYPES,
  KYC_INCOME_RANGES,
  KYC_OCCUPATIONS,
  KYC_STEPS,
  normalizeKycDetails,
  validateKycStep,
  type KycDetails,
  type KycIdType,
  type KycStep,
} from '@protrade/shared';
import { Sheet } from '@/components/Sheet';
import { Button, IconButton, Txt } from '@/components/ui';
import { api, convex } from '@/lib/convex';
import { dateTime } from '@/lib/format';
import { checkFile, fileType, uploadKycFile, useKyc, type PickedFile } from '@/lib/kyc';
import { goBack } from '@/lib/nav';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { colors, font, radius, space } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Option = { value: string; label: string };

const STEP_LABEL: Record<KycStep, string> = { personal: 'Personal', contact: 'Contact', employment: 'Employment', identity: 'Identity', address: 'Address' };
const ID_ICON: Record<KycIdType, IconName> = { aadhaar: 'card-outline', passport: 'book-outline', pan: 'id-card-outline', driving_licence: 'car-outline' };
const asOptions = (list: readonly string[]): Option[] => list.map((x) => ({ value: x, label: x }));
const COUNTRY_OPTIONS = asOptions(COUNTRIES);
const STATE_OPTIONS = asOptions(INDIAN_STATES);

type Slot = 'idFront' | 'idBack' | 'addressDoc';
type Upload = { file: PickedFile; storageId: Id<'_storage'> | null; busy: boolean; error: string | null };

const EMPTY: KycDetails = {
  fullName: '',
  dateOfBirth: '',
  gender: '',
  nationality: 'India',
  country: 'India',
  email: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
  employmentStatus: '',
  occupation: '',
  sourceOfFunds: '',
  annualIncome: '',
  idType: 'aadhaar',
  addressDocType: '',
};

/** "1994-03-12" ↔ "12/03/1994". */
const isoToDmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : '');
const dmyToIso = (dmy: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dmy);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/**
 * Identity verification (KYC). Shown once after sign-in (`?first=1`, skippable) and whenever the
 * user tries to deposit or trade without it. Five steps; documents upload to Convex file storage as
 * they're picked, then the form is submitted for an admin to review.
 */
export default function KycScreen() {
  const insets = useSafeAreaInsets();
  const { first } = useLocalSearchParams<{ first?: string }>();
  const kyc = useKyc();

  const header = (
    <View style={styles.header}>
      <IconButton name={first ? 'close' : 'chevron-back'} onPress={goBack} />
      <View style={{ flex: 1 }} />
      {first && kyc && kyc.status !== 'pending' && kyc.status !== 'approved' ? (
        <Pressable onPress={goBack} hitSlop={10}>
          <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.textDim }}>Skip for now</Txt>
        </Pressable>
      ) : null}
    </View>
  );

  if (!kyc)
    return (
      <View style={{ flex: 1, paddingTop: insets.top }}>
        {header}
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxxl }} />
      </View>
    );

  if (kyc.status === 'pending' || kyc.status === 'approved') {
    const ok = kyc.status === 'approved';
    return (
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }}>
        {header}
        <View style={styles.statusWrap}>
          <View style={[styles.statusIcon, { backgroundColor: ok ? colors.upDim : colors.warnDim }]}>
            <Ionicons name={ok ? 'shield-checkmark' : 'hourglass-outline'} size={30} color={ok ? colors.up : colors.warn} />
          </View>
          <Txt style={styles.statusTitle}>{ok ? 'Identity verified' : 'Under review'}</Txt>
          <Txt v="body" color={colors.textDim} style={{ marginTop: space.md, lineHeight: 22, textAlign: 'center' }}>
            {ok
              ? 'Your KYC is approved. You can deposit and trade.'
              : 'We’ve received your documents and our team is checking them. This usually takes less than a day. We’ll notify you when it’s done.'}
          </Txt>
          {kyc.submittedAt ? (
            <Txt v="small" style={{ marginTop: space.lg }}>
              Submitted {dateTime(kyc.submittedAt)}
            </Txt>
          ) : null}
        </View>
        <Button title="Done" size="lg" style={{ marginHorizontal: space.lg }} onPress={goBack} />
      </View>
    );
  }

  return <Wizard header={header} rejectReason={kyc.rejectReason} previous={kyc.previous} />;
}

function Wizard({ header, rejectReason, previous }: { header: ReactNode; rejectReason: string | null; previous: KycDetails | null }) {
  const insets = useSafeAreaInsets();
  const accountId = useApp((s) => s.accountId);
  const { user } = useUser();
  const scroll = useRef<ScrollView>(null);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<KycDetails>(() => ({
    ...EMPTY,
    phone: user?.primaryPhoneNumber?.phoneNumber ?? '',
    email: user?.primaryEmailAddress?.emailAddress ?? '',
    ...(previous ?? {}),
  }));
  const [dob, setDob] = useState(() => isoToDmy(previous?.dateOfBirth ?? ''));
  const [uploads, setUploads] = useState<Partial<Record<Slot, Upload>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof KycDetails>(k: K, v: KycDetails[K]) => {
    setError(null);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const stepId = KYC_STEPS[step]!;
  const idSpec = KYC_ID_TYPES.find((t) => t.value === form.idType)!;
  const details = (): KycDetails => normalizeKycDetails({ ...form, dateOfBirth: dmyToIso(dob) });

  const pick = async (slot: Slot, f: PickedFile) => {
    if (!accountId) return;
    const bad = checkFile(f);
    if (bad) {
      toast({ tone: 'error', title: 'Can’t use that file', body: bad });
      return;
    }
    setError(null);
    setUploads((u) => ({ ...u, [slot]: { file: f, storageId: null, busy: true, error: null } }));
    try {
      const storageId = await uploadKycFile(accountId, f);
      setUploads((u) => (u[slot]?.file.uri === f.uri ? { ...u, [slot]: { file: f, storageId, busy: false, error: null } } : u));
    } catch (e) {
      const message = (e as Error).message || 'Upload failed';
      setUploads((u) => (u[slot]?.file.uri === f.uri ? { ...u, [slot]: { file: f, storageId: null, busy: false, error: message } } : u));
    }
  };

  /** What stops this step, checked when the user continues. */
  const stepProblem = (): string | null => {
    const e = validateKycStep(stepId, details(), Date.now());
    if (e) return e;
    const ready = (s: Slot, what: string) => {
      const u = uploads[s];
      if (!u) return `Upload ${what}.`;
      if (u.busy) return 'Wait for your upload to finish.';
      if (!u.storageId) return `Upload ${what} again.`;
      return null;
    };
    if (stepId === 'identity') return ready('idFront', `the front side of your ${idSpec.label}`) ?? (idSpec.back ? ready('idBack', `the back side of your ${idSpec.label}`) : null);
    if (stepId === 'address') return ready('addressDoc', 'your proof of address') ?? (confirmed ? null : 'Tick the box to confirm your information.');
    return null;
  };

  const next = () => {
    const p = stepProblem();
    if (p) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(p);
      return;
    }
    setError(null);
    if (step < KYC_STEPS.length - 1) {
      setStep(step + 1);
      scroll.current?.scrollTo({ y: 0, animated: false });
    } else void submit();
  };

  const back = () => {
    setError(null);
    if (step === 0) goBack();
    else setStep(step - 1);
  };

  const submit = async () => {
    if (!accountId) return;
    setBusy(true);
    try {
      const res = await convex.mutation(api.kyc.submit, {
        accountId,
        details: details(),
        idFront: uploads.idFront!.storageId!,
        idBack: idSpec.back ? uploads.idBack!.storageId! : null,
        addressDoc: uploads.addressDoc!.storageId!,
        confirmed,
      });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: 'Documents submitted', body: 'We’ll notify you once your identity is verified.' });
    } catch (e) {
      setError((e as Error).message || 'Couldn’t submit. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const last = step === KYC_STEPS.length - 1;

  return (
    <KeyboardAvoidingView style={{ flex: 1, paddingTop: insets.top }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {header}
      <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
        <Txt v="title" style={{ textAlign: 'center' }}>
          KYC Verification
        </Txt>
        <Txt v="small" style={{ textAlign: 'center', marginTop: 6, lineHeight: 18, fontSize: 13 }}>
          Complete your identity verification to unlock deposits and trading.
        </Txt>
        <Stepper step={step} />

        {rejectReason && step === 0 ? (
          <View style={styles.rejected}>
            <Ionicons name="alert-circle" size={18} color={colors.down} />
            <View style={{ flex: 1 }}>
              <Txt style={{ fontFamily: font.semibold, fontSize: 13.5, color: colors.text }}>Your last submission wasn’t approved</Txt>
              <Txt v="small" color={colors.textDim} style={{ marginTop: 3, lineHeight: 18 }}>
                {rejectReason} Please check your details and upload new documents.
              </Txt>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          {stepId === 'personal' ? (
            <>
              <CardTitle icon="person-outline" title="Personal Details" />
              <Field label="Full Name">
                <Input value={form.fullName} onChangeText={(v) => set('fullName', v)} placeholder="As on your ID document" autoCapitalize="words" autoComplete="name" maxLength={100} />
              </Field>
              <Field label="Date of Birth">
                <Input
                  icon="calendar-outline"
                  iconRight
                  value={dob}
                  onChangeText={(v) => {
                    setError(null);
                    setDob(maskDate(v, dob));
                  }}
                  placeholder="DD/MM/YYYY"
                  keyboardType="number-pad"
                  maxLength={10}
                />
              </Field>
              <Field label="Gender">
                <Select title="Gender" options={KYC_GENDERS} value={form.gender} onChange={(v) => set('gender', v)} placeholder="Select gender" />
              </Field>
              <Field label="Nationality">
                <Select title="Nationality" options={COUNTRY_OPTIONS} value={form.nationality} onChange={(v) => set('nationality', v)} placeholder="Select nationality" search />
              </Field>
              <Field label="Country of Residence" last>
                <Select
                  title="Country of residence"
                  options={COUNTRY_OPTIONS}
                  value={form.country}
                  onChange={(v) => {
                    set('country', v);
                    set('state', '');
                  }}
                  placeholder="Select country"
                  search
                />
              </Field>
            </>
          ) : stepId === 'contact' ? (
            <>
              <CardTitle icon="call-outline" title="Contact & Address Details" />
              <Field label="Email Address">
                <Input icon="mail-outline" value={form.email} onChangeText={(v) => set('email', v)} placeholder="Enter your email address" keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={120} />
              </Field>
              <Field label="Mobile Number">
                <Input icon="phone-portrait-outline" value={form.phone} onChangeText={(v) => set('phone', v)} placeholder="+91 98765 43210" keyboardType="phone-pad" autoComplete="tel" maxLength={18} />
              </Field>
              <Field label="Residential Address">
                <Input icon="location-outline" value={form.address} onChangeText={(v) => set('address', v)} placeholder="House / flat, street, area" multiline maxLength={300} style={{ minHeight: 72, textAlignVertical: 'top', paddingTop: 12 }} />
              </Field>
              <Field label="City">
                <Input value={form.city} onChangeText={(v) => set('city', v)} placeholder="Enter city" autoCapitalize="words" maxLength={80} />
              </Field>
              <Field label="State">
                {form.country === 'India' ? (
                  <Select title="State" options={STATE_OPTIONS} value={form.state} onChange={(v) => set('state', v)} placeholder="Select state" search />
                ) : (
                  <Input value={form.state} onChangeText={(v) => set('state', v)} placeholder="State / province / region" autoCapitalize="words" maxLength={80} />
                )}
              </Field>
              <Field label="Postal Code" last>
                <Input value={form.postalCode} onChangeText={(v) => set('postalCode', v)} placeholder="Enter postal code" keyboardType={form.country === 'India' ? 'number-pad' : 'default'} autoCapitalize="characters" maxLength={10} />
              </Field>
            </>
          ) : stepId === 'employment' ? (
            <>
              <CardTitle icon="briefcase-outline" title="Employment Details" />
              <Field label="Employment Status">
                <Select title="Employment status" options={KYC_EMPLOYMENT_STATUSES} value={form.employmentStatus} onChange={(v) => set('employmentStatus', v)} placeholder="Select employment status" />
              </Field>
              <Field label="Occupation / Job Title">
                <Select title="Occupation" options={KYC_OCCUPATIONS} value={form.occupation} onChange={(v) => set('occupation', v)} placeholder="Select occupation" />
              </Field>
              <Field label="Source of Funds">
                <Select title="Source of funds" options={KYC_FUND_SOURCES} value={form.sourceOfFunds} onChange={(v) => set('sourceOfFunds', v)} placeholder="Select source of funds" />
              </Field>
              <Field label="Annual Income (USD)" last>
                <Select title="Annual income" options={KYC_INCOME_RANGES} value={form.annualIncome} onChange={(v) => set('annualIncome', v)} placeholder="Select annual income range" />
              </Field>
            </>
          ) : stepId === 'identity' ? (
            <>
              <CardTitle icon="id-card-outline" title="Identity Proof (ID Document)" />
              <Txt style={styles.label}>Select ID Type</Txt>
              <View style={{ gap: space.sm }}>
                {KYC_ID_TYPES.map((t) => {
                  const on = form.idType === t.value;
                  return (
                    <Pressable
                      key={t.value}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        set('idType', t.value);
                      }}
                      style={styles.radioRow}>
                      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.accent : colors.textMute} />
                      <View style={[styles.idOption, on && styles.idOptionOn]}>
                        <Ionicons name={ID_ICON[t.value]} size={17} color={on ? colors.accent : colors.textDim} />
                        <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{t.label}</Txt>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              <Txt style={[styles.label, { marginTop: space.xl }]}>Upload ID Document</Txt>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <UploadBox label={idSpec.back ? 'Front side' : 'Photo page / front'} upload={uploads.idFront} onPick={(f) => void pick('idFront', f)} />
                {idSpec.back ? <UploadBox label="Back side" upload={uploads.idBack} onPick={(f) => void pick('idBack', f)} /> : null}
              </View>
              <Hint />
            </>
          ) : (
            <>
              <CardTitle icon="home-outline" title="Proof of Address" />
              <Field label="Select Document Type">
                <Select title="Proof of address" options={KYC_ADDRESS_DOCS} value={form.addressDocType} onChange={(v) => set('addressDocType', v)} placeholder="Select proof of address" />
              </Field>
              <Txt style={styles.label}>Upload Proof of Address</Txt>
              <UploadBox label="Proof of address" upload={uploads.addressDoc} onPick={(f) => void pick('addressDoc', f)} wide />
              <Hint />
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  setError(null);
                  setConfirmed((c) => !c);
                }}
                style={styles.confirmRow}>
                <View style={[styles.checkbox, confirmed && styles.checkboxOn]}>{confirmed ? <Ionicons name="checkmark" size={15} color="#fff" /> : null}</View>
                <Txt v="small" color={colors.textDim} style={{ flex: 1, lineHeight: 18, fontSize: 13 }}>
                  I confirm that the information provided is true and correct, and the documents uploaded are valid and belong to me.
                </Txt>
              </Pressable>
            </>
          )}
        </View>

        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md, textAlign: 'center' }}>
            {error}
          </Txt>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        {last ? (
          <View style={{ flex: 1, gap: space.sm }}>
            <Button title="Submit for Verification" icon="shield-checkmark-outline" size="lg" loading={busy} onPress={next} />
            <Button title="Back" tone="ghost" size="sm" disabled={busy} onPress={back} />
          </View>
        ) : (
          <>
            <Button title="Back" icon="chevron-back" tone="secondary" size="lg" style={{ flex: 1 }} onPress={back} />
            <Button title="Continue" size="lg" style={{ flex: 1.4 }} onPress={next} />
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** Keeps "DD/MM/YYYY" as the user types digits; deleting a slash deletes the digit before it. */
function maskDate(next: string, prev: string): string {
  let digits = next.replace(/\D/g, '');
  if (next.length < prev.length && prev.endsWith('/') && !next.endsWith('/')) digits = digits.slice(0, -1);
  digits = digits.slice(0, 8);
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean);
  let out = parts.join('/');
  if ((digits.length === 2 || digits.length === 4) && next.length > prev.length) out += '/';
  return out;
}

function Stepper({ step }: { step: number }) {
  return (
    <View style={styles.stepper}>
      {KYC_STEPS.map((s, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <View key={s} style={{ flex: 1, alignItems: 'center' }}>
            <View style={styles.stepTrack}>
              <View style={[styles.stepLine, { opacity: i === 0 ? 0 : 1, backgroundColor: i <= step ? colors.accent : colors.border }]} />
              <View style={[styles.stepDot, done && { backgroundColor: colors.accentStrong, borderColor: colors.accentStrong }, current && styles.stepDotCurrent]}>
                {done ? (
                  <Ionicons name="checkmark" size={14} color="#fff" />
                ) : (
                  <Txt style={{ fontFamily: font.bold, fontSize: 12, color: current ? '#fff' : colors.textMute }}>{i + 1}</Txt>
                )}
              </View>
              <View style={[styles.stepLine, { opacity: i === KYC_STEPS.length - 1 ? 0 : 1, backgroundColor: i < step ? colors.accent : colors.border }]} />
            </View>
            <Txt numberOfLines={1} style={{ marginTop: 6, fontSize: 11, fontFamily: current ? font.bold : font.medium, color: current ? colors.text : colors.textMute }}>
              {STEP_LABEL[s]}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

function CardTitle({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg }}>
      <Ionicons name={icon} size={21} color={colors.accent} />
      <Txt v="heading">{title}</Txt>
    </View>
  );
}

function Field({ label, children, last }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <View style={{ marginBottom: last ? 0 : space.lg }}>
      <Txt style={styles.label}>{label}</Txt>
      {children}
    </View>
  );
}

function Input({ icon, iconRight, style, ...rest }: TextInputProps & { icon?: IconName; iconRight?: boolean }) {
  const ic = icon ? <Ionicons name={icon} size={17} color={colors.textMute} /> : null;
  return (
    <View style={styles.inputWrap}>
      {!iconRight ? ic : null}
      <TextInput placeholderTextColor={colors.textMute} style={[styles.input, style]} {...rest} />
      {iconRight ? ic : null}
    </View>
  );
}

function Select({
  title,
  options,
  value,
  onChange,
  placeholder,
  search,
}: {
  title: string;
  options: readonly Option[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  search?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const shown = useMemo(() => (q ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options), [options, q]);
  return (
    <>
      <Pressable
        onPress={() => {
          setQ('');
          setOpen(true);
        }}
        style={({ pressed }) => [styles.inputWrap, { opacity: pressed ? 0.75 : 1 }]}>
        <Txt numberOfLines={1} style={{ flex: 1, fontFamily: font.regular, fontSize: 15, color: current ? colors.text : colors.textMute }}>
          {current?.label ?? placeholder}
        </Txt>
        <Ionicons name="chevron-down" size={17} color={colors.textDim} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        {search ? (
          <View style={[styles.inputWrap, { marginBottom: space.md }]}>
            <Ionicons name="search" size={16} color={colors.textMute} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={colors.textMute} style={styles.input} autoCorrect={false} />
          </View>
        ) : null}
        <View>
          {shown.map((o) => {
            const on = o.value === value;
            return (
              <Pressable
                key={o.value}
                onPress={() => {
                  void Haptics.selectionAsync();
                  onChange(o.value);
                  setOpen(false);
                }}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surface3 }]}>
                <Txt style={{ flex: 1, fontFamily: on ? font.semibold : font.regular, fontSize: 15, color: on ? colors.text : colors.textDim }}>{o.label}</Txt>
                {on ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : null}
              </Pressable>
            );
          })}
          {shown.length === 0 ? (
            <Txt v="small" style={{ textAlign: 'center', paddingVertical: space.lg }}>
              No matches
            </Txt>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

function Hint() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: space.md }}>
      <Ionicons name="information-circle-outline" size={14} color={colors.textMute} />
      <Txt v="small" style={{ fontSize: 11.5 }}>
        JPG, PNG or PDF · Max 10 MB each
      </Txt>
    </View>
  );
}

/** A dashed drop box: tap to take a photo, pick from the gallery or choose a PDF. Uploads right away. */
function UploadBox({ label, upload, onPick, wide }: { label: string; upload: Upload | undefined; onPick: (f: PickedFile) => void; wide?: boolean }) {
  const [choosing, setChoosing] = useState(false);

  const fromImage = async (camera: boolean) => {
    setChoosing(false);
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
    if (!perm.granted) {
      toast({ tone: 'warn', title: 'Camera access needed', body: 'Allow camera access in Settings, or choose a file instead.' });
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: 0.7,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    const name = a.fileName ?? a.uri.split('/').pop() ?? 'photo.jpg';
    onPick({ uri: a.uri, name, mimeType: fileType(name, a.mimeType) ?? 'image/jpeg', size: a.fileSize ?? null });
  };

  const fromFiles = async () => {
    setChoosing(false);
    const res = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'application/pdf'], copyToCacheDirectory: true, multiple: false });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    onPick({ uri: a.uri, name: a.name, mimeType: fileType(a.name, a.mimeType) ?? '', size: a.size ?? null });
  };

  const f = upload?.file;
  const isPdf = f?.mimeType === 'application/pdf';
  return (
    <>
      <Pressable onPress={() => !upload?.busy && setChoosing(true)} style={({ pressed }) => [styles.drop, wide && { height: 170 }, upload?.error && { borderColor: colors.down }, pressed && { opacity: 0.75 }]}>
        {f && !isPdf ? <Image source={{ uri: f.uri }} style={[StyleSheet.absoluteFill, { borderRadius: radius.md, opacity: 0.45 }]} contentFit="cover" /> : null}
        {upload?.busy ? (
          <>
            <ActivityIndicator color={colors.accent} />
            <Txt v="small" style={{ marginTop: space.sm }}>
              Uploading…
            </Txt>
          </>
        ) : upload?.storageId ? (
          <>
            <View style={styles.doneBadge}>
              <Ionicons name={isPdf ? 'document-text' : 'checkmark'} size={18} color="#fff" />
            </View>
            <Txt numberOfLines={1} style={{ marginTop: space.sm, fontFamily: font.semibold, fontSize: 12.5, color: colors.text, maxWidth: '90%' }}>
              {isPdf ? f!.name : label}
            </Txt>
            <Txt v="small" style={{ fontSize: 11, marginTop: 2, color: colors.textDim }}>
              Uploaded · tap to replace
            </Txt>
          </>
        ) : (
          <>
            <Ionicons name={upload?.error ? 'refresh' : 'cloud-upload-outline'} size={26} color={upload?.error ? colors.down : colors.textDim} />
            <Txt style={{ marginTop: space.sm, fontFamily: font.semibold, fontSize: 12.5, color: colors.text, textAlign: 'center' }}>
              {upload?.error ? 'Tap to try again' : wide ? 'Upload document' : `Upload ${label}`}
            </Txt>
            <Txt v="small" style={{ fontSize: 11, marginTop: 2, textAlign: 'center', color: upload?.error ? colors.down : colors.textMute }}>
              {upload?.error ?? '(Required)'}
            </Txt>
            {wide && !upload?.error ? (
              <View style={styles.chooseBtn}>
                <Ionicons name="folder-open-outline" size={15} color={colors.accent} />
                <Txt style={{ fontFamily: font.semibold, fontSize: 13, color: colors.accent }}>Choose File</Txt>
              </View>
            ) : null}
          </>
        )}
      </Pressable>
      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={label} subtitle="A clear, well-lit photo with all four corners visible">
        <View style={{ gap: space.sm }}>
          <Button title="Take photo" icon="camera-outline" tone="secondary" size="lg" onPress={() => void fromImage(true)} />
          <Button title="Choose from gallery" icon="images-outline" tone="secondary" size="lg" onPress={() => void fromImage(false)} />
          <Button title="Choose PDF or file" icon="document-outline" tone="secondary" size="lg" onPress={() => void fromFiles()} />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  stepper: { flexDirection: 'row', marginTop: space.xl, marginBottom: space.lg },
  stepTrack: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  stepLine: { flex: 1, height: 2 },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  stepDotCurrent: { backgroundColor: colors.accentStrong, borderColor: colors.accent, borderWidth: 2 },
  card: {
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  label: { fontFamily: font.semibold, fontSize: 13.5, color: colors.text, marginBottom: space.sm },
  inputWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  input: { flex: 1, minHeight: 46, color: colors.text, fontFamily: font.regular, fontSize: 15, paddingVertical: 0 },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: space.sm, borderRadius: radius.sm },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  idOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    height: 46,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  idOptionOn: { backgroundColor: colors.accentDim, borderColor: colors.accent, borderWidth: 1 },
  drop: {
    flex: 1,
    height: 130,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface2,
    overflow: 'hidden',
  },
  doneBadge: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.upStrong, alignItems: 'center', justifyContent: 'center' },
  chooseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: space.md,
    paddingHorizontal: space.lg,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
  },
  confirmRow: { flexDirection: 'row', gap: space.md, marginTop: space.xl, alignItems: 'flex-start' },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.textMute, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  checkboxOn: { backgroundColor: colors.accentStrong, borderColor: colors.accentStrong },
  rejected: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.md,
    marginBottom: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.downDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.down,
  },
  footer: {
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  statusWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  statusIcon: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
  statusTitle: { fontFamily: font.bold, fontSize: 28, letterSpacing: -0.8, color: colors.text },
});
