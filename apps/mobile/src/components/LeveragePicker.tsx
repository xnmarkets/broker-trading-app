import { useQuery } from 'convex/react';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { View } from 'react-native';
import { api, convex } from '@/lib/convex';
import { useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { space } from '@/theme';
import { Chip, Txt } from './ui';

const FALLBACK_LEVERAGES = [100, 200, 300, 400, 500, 1000, 2000];

/** Leverage chips for the account (Home quick action sheet and Settings). Applies to new positions. */
export function LeveragePicker({ onChanged }: { onChanged?: (leverage: number) => void }) {
  const accountId = useApp((s) => s.accountId);
  const current = useApp((s) => s.account?.leverage);
  const acct = useQuery(api.accounts.get, accountId ? { accountId } : 'skip');
  const options = acct?.leverageOptions ?? FALLBACK_LEVERAGES;
  const [pending, setPending] = useState<number | null>(null);

  const change = async (l: number) => {
    if (!accountId || l === current || pending !== null) return;
    setPending(l);
    try {
      const res = await convex.mutation(api.accounts.setLeverage, { accountId, leverage: l });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: 'success', title: `Leverage set to 1:${l}`, body: 'Applies to new positions.' });
      onChanged?.(l);
    } catch (e) {
      toast({ tone: 'error', title: 'Couldn’t change leverage', body: (e as Error).message });
    } finally {
      setPending(null);
    }
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map((l) => (
          <Chip key={l} label={pending === l ? '…' : `1:${l}`} active={current === l} onPress={() => void change(l)} />
        ))}
      </View>
      <Txt v="small" style={{ marginTop: space.sm, marginLeft: 4, fontSize: 11.5, lineHeight: 16 }}>
        Forex, metals and oil use your leverage; crypto is capped at 1:20. Higher leverage means less margin — and faster
        stop-outs. Open positions keep the leverage they were opened with.
      </Txt>
    </View>
  );
}
