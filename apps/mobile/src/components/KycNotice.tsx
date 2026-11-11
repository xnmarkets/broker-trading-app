import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { colors, font, radius, space } from '@/theme';
import { Txt } from './ui';

/** Why an action is locked until KYC is approved. */
export function KycNotice({ action, status }: { action: 'deposit' | 'trade'; status: 'none' | 'pending' | 'approved' | 'rejected' }) {
  const pending = status === 'pending';
  const title = pending ? 'Verification under review' : status === 'rejected' ? 'Verification not approved' : 'Verify your identity first';
  const body = pending
    ? `You can ${action} as soon as your documents are approved. We’ll notify you.`
    : status === 'rejected'
      ? `Your last submission wasn’t approved. Resubmit your documents to ${action}.`
      : `To ${action}, complete a quick identity check (KYC): your details, an ID document and a proof of address.`;
  return (
    <View style={[styles.box, { borderColor: pending ? colors.warn : colors.accent, backgroundColor: pending ? colors.warnDim : colors.accentDim }]}>
      <Ionicons name={pending ? 'hourglass-outline' : 'shield-checkmark-outline'} size={20} color={pending ? colors.warn : colors.accent} />
      <View style={{ flex: 1 }}>
        <Txt style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{title}</Txt>
        <Txt v="small" color={colors.textDim} style={{ marginTop: 3, lineHeight: 18 }}>
          {body}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});
