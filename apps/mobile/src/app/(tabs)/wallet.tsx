import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "convex/react";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_INFO,
  MAX_TRADING_WALLETS,
  dec,
  type AccountType,
  type Dec,
  type LivePosition,
  type PendingOrder,
} from "@protrade/shared";
import {
  AddBankAccountForm,
  BankAccountPicker,
  payoutShort,
} from "@/components/BankAccounts";
import { ConnectionBanner } from "@/components/chrome";
import { CryptoDeposit } from "@/components/CryptoDeposit";
import {
  AddCryptoAddressForm,
  CryptoAddressPicker,
  cryptoShort,
} from "@/components/CryptoAddresses";
import { KycNotice } from "@/components/KycNotice";
import { REVERIFY_CODE_LENGTH, ReverifyCode } from "@/components/ReverifyCode";
import {
  ManageOrderSheet,
  ManagePositionSheet,
  OrderCard,
  PositionCard,
} from "@/components/positions";
import { Sheet } from "@/components/Sheet";
import { NO_APP, openUpi, UpiOrders, UpiPayCard } from "@/components/UpiOrders";
import {
  AmountPicker,
  TransferSheet,
  WalletPickerSheet,
} from "@/components/wallet";
import { AccountSwitcherSheet } from "@/components/AccountSwitcher";
import { Button, Chip, EmptyState, Segmented, Tag, Txt } from "@/components/ui";
import { api, convex } from "@/lib/convex";
import { usd } from "@/lib/format";
import { useKyc } from "@/lib/kyc";
import { inr } from "@/lib/pro";
import { useEmailReverify } from "@/lib/reverify";
import { useApp } from "@/lib/store";
import { toast } from "@/lib/toast";
import {
  canOpenWallet,
  fiatOf,
  requireLive,
  switchWallet,
  useIsDemo,
  useWallets,
  walletLabel,
} from "@/lib/wallets";
import { colors, font, pnlColor, radius, space } from "@/theme";

// The wallet page: what the user holds, the four things they can do with it, and the wallet they
// are trading on with its open positions. The full list of transactions lives on /history, so the
// balance and the actions aren't buried under it.

const WITHDRAW_PRESETS = ["100", "500", "1000", "5000"];
/** Presets below the account's minimum would always be rejected, so they are dropped. */
const RESET_PRESETS = ["1000", "10000", "50000", "100000"];

const NO_POSITIONS: LivePosition[] = [];
const NO_ORDERS: PendingOrder[] = [];

/** Hidden balances show as dots, so the screen can be shown to someone without showing the number. */
const HIDDEN = "••••••";

type Sheets =
  "deposit" | "withdraw" | "reset" | "transfer" | "switch" | "newWallet" | null;

function Action({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={styles.action}
    >
      <View style={styles.actionIcon}>
        <Ionicons name={icon} size={20} color={colors.text} />
      </View>
      <Txt
        v="small"
        style={{ marginTop: 7, fontSize: 12, color: colors.textDim }}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

export default function Wallet() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ sheet?: string }>();
  const accountId = useApp((s) => s.accountId);
  const account = useApp((s) => s.account);
  const wallets = useWallets();
  const isDemo = useIsDemo();
  const [sheet, setSheet] = useState<Sheets>(null);
  const [hidden, setHidden] = useState(false);
  const [tab, setTab] = useState<"open" | "pending">("open");
  const [symbol, setSymbol] = useState<string | null>(null);
  /** Deposit amount in dollars; the rupees to pay are worked out at the admin-set rate. */
  const [amount, setAmount] = useState("50");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  /** The bank account picked in the Withdraw sheet; null = the newest saved one. */
  const [payoutId, setPayoutId] = useState<string | null>(null);
  /** True while the Withdraw sheet shows the add-a-bank-account form. */
  const [addingBank, setAddingBank] = useState(false);
  /** Bank or USDT, for users allowed both (see payouts.routes). */
  const [withdrawMethod, setWithdrawMethod] = useState<"bank" | "crypto">("bank");
  /** The USDT address picked in the Withdraw sheet; null = the newest saved one. */
  const [cryptoPayoutId, setCryptoPayoutId] = useState<string | null>(null);
  /** True while the Withdraw sheet shows the add-a-USDT-address form. */
  const [addingCrypto, setAddingCrypto] = useState(false);
  /** The wallet a withdrawal is taken from; null = the default (the Fiat Wallet). */
  const [withdrawFromId, setWithdrawFromId] = useState<string | null>(null);
  const [pickingFrom, setPickingFrom] = useState(false);
  /** How the user deposits: UPI / bank transfer in rupees, or USDT. */
  const [depositMethod, setDepositMethod] = useState<"upi" | "crypto">("upi");
  const [resetTo, setResetTo] = useState("10000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Emailed-code step before a withdrawal (Clerk reverification); see lib/reverify.ts. */
  const reverify = useEmailReverify();
  const [reverifyCode, setReverifyCode] = useState("");
  const [managePos, setManagePos] = useState<string | null>(null);
  const [manageOrder, setManageOrder] = useState<string | null>(null);
  /** The type the next wallet opens as; the sheet resets it to Standard each time it opens. */
  const [newType, setNewType] = useState<AccountType>("standard");
  const kyc = useKyc();
  const kycBlocked = kyc?.blocked === true;

  const positions = useApp((s) => s.account?.positions ?? NO_POSITIONS);
  const orders = useApp((s) => s.account?.orders ?? NO_ORDERS);
  const fiat = fiatOf(wallets);
  // Deposits and withdrawals move cash, which lives in the fiat wallet; trading wallets are funded
  // by transfer. Before the user's fiat wallet has loaded, fall back to the wallet in hand.
  const cashId = fiat?.id ?? accountId;
  // Limits can be set per client by an admin, so ask for the ones on this client's cash wallet.
  const depositInfo = useQuery(
    api.billing.depositInfo,
    cashId ? { accountId: cashId } : {},
  );

  // UPI deposits waiting for a UTR or for review (they're credited once an admin confirms them).
  const cashStatus = useQuery(
    api.billing.status,
    cashId && !isDemo ? { accountId: cashId } : "skip",
  );
  const depositOrders = useMemo(
    () => (cashStatus?.upiOrders ?? []).filter((o) => o.plan === "funds"),
    [cashStatus],
  );

  const open = (s: Sheets) => {
    const names: Partial<Record<NonNullable<Sheets>, string>> = {
      deposit: "Deposit",
      withdraw: "Withdraw",
      transfer: "Transfer",
      newWallet: "Opening a wallet",
    };
    const feature = s ? names[s] : undefined;
    if (feature && !requireLive(isDemo, wallets, feature)) return;
    setError(null);
    if (s === "withdraw") {
      reverify.cancel();
      setReverifyCode("");
      setWithdrawAmount("");
      setAddingBank(false);
      setAddingCrypto(false);
      setWithdrawFromId(null);
    }
    // Opening a wallet starts from the default type each time, rather than the last one picked.
    if (s === "newWallet") setNewType("standard");
    setSheet(s);
  };

  useEffect(() => {
    if (
      params.sheet === "deposit" ||
      params.sheet === "withdraw" ||
      params.sheet === "transfer"
    ) {
      open(params.sheet);
      router.setParams({ sheet: undefined });
    }
  }, [params.sheet]);

  const money = (v: string | null | undefined) => (hidden ? HIDDEN : usd(v));

  const run = async (
    fn: () => Promise<{ ok: true } | { ok: false; message: string }>,
    msg: string,
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({ tone: "success", title: msg });
      setSheet(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Records a recent code entry (if any), then sends the withdrawal. If the server wants a recent email code
   * (REVERIFY_REQUIRED), emails one and shows the code step; with `code`, checks it first and retries.
   */
  const submitWithdraw = async (code?: string) => {
    if (!withdrawFrom || !destination) return;
    setBusy(true);
    setError(null);
    try {
      if (code) await reverify.verify(code);
      await reverify.confirm();
      const res = await convex.mutation(api.accounts.withdraw, {
        accountId: withdrawFrom.id,
        amount: withdrawAmount,
        ...(isCryptoOut
          ? { cryptoPayoutId: cryptoPayout!.id }
          : { payoutAccountId: payout!.id }),
      });
      if (!res.ok && res.code === "REVERIFY_REQUIRED" && !code) {
        setReverifyCode("");
        await reverify.sendCode();
        return;
      }
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({
        tone: "success",
        title: `Withdrawal of ${usd(withdrawAmount)} to ${destinationShort} requested. It shows as Pending until we send it.`,
      });
      setSheet(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const isAmount = (v: string) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0;
  const depositRate = depositInfo ? Number(depositInfo.inrPerUsd) : null;
  const depositUsd = isAmount(amount) ? Number(amount) : null;
  /** Whole rupees to pay for the dollars entered, rounded up so the credit never falls short. */
  const depositInr =
    depositUsd !== null && depositRate
      ? Math.ceil(depositUsd * depositRate - 1e-9)
      : null;
  /** Largest dollar amount the rupee cap allows. */
  const depositMaxUsd =
    depositInfo && depositRate
      ? Math.floor((depositInfo.maxInr / depositRate) * 100 + 1e-9) / 100
      : null;
  const depositError =
    !depositInfo || depositUsd === null || depositInr === null
      ? null
      : depositUsd < depositInfo.minUsd || depositInr < depositInfo.minInr
        ? `Minimum deposit is $${depositInfo.minUsd} (${inr(depositInfo.minInr * 100)})`
        : depositInr > depositInfo.maxInr
          ? `Maximum deposit is ${depositMaxUsd !== null ? usd(String(depositMaxUsd)) : ""} (${inr(depositInfo.maxInr * 100)})`
          : null;
  const validAmount =
    depositInfo?.enabled === true &&
    depositInr !== null &&
    depositError === null;
  /** What the user pays, in paise. */
  const depositPaise = depositInr !== null ? depositInr * 100 : null;
  /** What gets credited, at the admin-set rate, rounded down to the cent (the server does the same). */
  const depositCredit =
    depositInfo && depositInr !== null
      ? (
          Math.floor(
            (depositInr / Number(depositInfo.inrPerUsd)) * 100 + 1e-9,
          ) / 100
        ).toFixed(2)
      : null;

  /** Creates (or reuses) the UPI order for this deposit amount; throws with a message. */
  const ensureDeposit = async () => {
    if (!cashId || !validAmount) throw new Error("Enter an amount.");
    const res = await convex.action(api.billing.createUpiDepositOrder, {
      accountId: cashId,
      amount: String(depositInr),
    });
    if (!res.ok) throw new Error(res.message);
    return res;
  };

  const payDepositInApp = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await ensureDeposit();
      if (!(await openUpi(res.link))) setError(NO_APP);
    } catch (e) {
      setError((e as Error).message || "Couldn’t start the payment");
    } finally {
      setBusy(false);
    }
  };

  // The unpaid deposit order for exactly this amount, if one is open; otherwise the card creates it.
  const currentDeposit =
    depositPaise === null
      ? null
      : (depositOrders.find(
          (o) => o.state === "awaiting_utr" && o.amount === depositPaise,
        ) ?? null);

  // Withdrawals go to one of the user's saved bank accounts; with none saved, the sheet asks for one.
  const payouts = useQuery(api.payouts.list, isDemo ? "skip" : {});
  const payout =
    payouts?.find((p) => p.id === payoutId) ??
    payouts?.[payouts.length - 1] ??
    null;
  // Where the user may withdraw to depends on how they deposited: crypto deposits go back out as
  // USDT (up to what was deposited in USDT, if they also paid by UPI), UPI / bank ones to a bank.
  const routes = useQuery(api.payouts.routes, isDemo ? "skip" : {});
  const cryptoPayouts = useQuery(
    api.payouts.listCrypto,
    isDemo || !routes?.crypto ? "skip" : {},
  );
  const method: "bank" | "crypto" =
    routes && !routes.bank ? "crypto" : routes?.crypto ? withdrawMethod : "bank";
  const isCryptoOut = method === "crypto";
  const cryptoPayout =
    cryptoPayouts?.find((w) => w.id === cryptoPayoutId) ??
    cryptoPayouts?.[cryptoPayouts.length - 1] ??
    null;
  // Bank details are saved once and picked from then on; the form opens only when the user asks.
  const showBankForm = addingBank && !isCryptoOut;
  const showCryptoForm = addingCrypto && isCryptoOut;
  const showForm = showBankForm || showCryptoForm;
  const destinations = isCryptoOut ? cryptoPayouts : payouts;
  const destination = isCryptoOut ? cryptoPayout : payout;
  const destinationShort = isCryptoOut
    ? cryptoPayout
      ? cryptoShort(cryptoPayout)
      : "USDT"
    : payout
      ? payoutShort(payout)
      : "bank";

  // A withdrawal can come straight out of any live wallet: the Fiat Wallet (its balance) or a
  // trading wallet (its free margin), so the user needn't transfer to the Fiat Wallet first.
  const withdrawSources = useMemo(
    () => wallets.filter((w) => !w.demo),
    [wallets],
  );
  const withdrawFrom =
    withdrawSources.find((w) => w.id === withdrawFromId) ??
    fiat ??
    withdrawSources[0] ??
    null;
  const walletAvailable = withdrawFrom?.available ?? "0.00";
  // A USDT withdrawal is also capped at what's left of the user's USDT deposits (mixed depositors).
  const maxWithdraw =
    isCryptoOut && routes?.cryptoMax != null && dec(routes.cryptoMax).lt(walletAvailable)
      ? routes.cryptoMax
      : walletAvailable;
  const overWithdraw =
    isAmount(withdrawAmount) && dec(withdrawAmount).gt(maxWithdraw);
  const minWithdraw = String(depositInfo?.minWithdrawUsd ?? 50);
  const underWithdraw =
    isAmount(withdrawAmount) && dec(withdrawAmount).lt(minWithdraw);
  const maxWithdrawLimit =
    depositInfo?.maxWithdrawUsd != null ? String(depositInfo.maxWithdrawUsd) : null;
  const aboveWithdrawLimit =
    isAmount(withdrawAmount) &&
    maxWithdrawLimit !== null &&
    dec(withdrawAmount).gt(maxWithdrawLimit);
  const validWithdraw =
    isAmount(withdrawAmount) &&
    !overWithdraw &&
    !underWithdraw &&
    !aboveWithdrawLimit;
  /** Rupee value of the withdrawal at the admin-set rate, rounded down to the paisa (the server does the same). */
  const withdrawInr =
    depositInfo && isAmount(withdrawAmount)
      ? (
          Math.floor(
            Number(withdrawAmount) *
              Number(depositInfo.withdrawInrPerUsd) *
              100 +
              1e-6,
          ) / 100
        ).toFixed(2)
      : null;

  /** Everything the user holds: the cash in their fiat wallet plus the equity of every trading wallet. */
  const total = useMemo(
    // Live counts the fiat hub and live trading wallets; Demo counts only the demo wallet.
    () =>
      wallets
        .filter((w) => (isDemo ? w.demo : !w.demo))
        .reduce(
          (sum, w) => sum.plus(w.kind === "fiat" ? w.balance : w.equity),
          dec(0),
        )
        .toFixed(2),
    [wallets, isDemo],
  );

  const symbols = useMemo(
    () => [...new Set(positions.map((p) => p.symbol))],
    [positions],
  );
  const shownPositions = useMemo(
    () => positions.filter((p) => !symbol || p.symbol === symbol),
    [positions, symbol],
  );
  const shownOrders = useMemo(
    () => orders.filter((o) => !symbol || o.symbol === symbol),
    [orders, symbol],
  );

  const closeAll = async () => {
    if (!accountId || shownPositions.length === 0) return;
    setBusy(true);
    try {
      const res = await convex.mutation(api.trading.closeAll, {
        accountId,
        ...(symbol ? { symbol } : {}),
      });
      if (!res.ok) throw new Error(res.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({
        tone: res.skipped > 0 ? "warn" : "success",
        title: `${res.closed} position${res.closed === 1 ? "" : "s"} closed`,
        ...(res.skipped > 0
          ? {
              body: `${res.skipped} couldn’t be closed — that market is closed right now.`,
            }
          : {}),
      });
    } catch (e) {
      toast({
        tone: "error",
        title: "Couldn’t close everything",
        body: (e as Error).message,
      });
    } finally {
      setBusy(false);
    }
  };

  const createWallet = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await convex.mutation(api.accounts.createWallet, {
        type: newType,
      });
      if (!res.ok) throw new Error(res.message);
      await switchWallet(res.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast({
        tone: "success",
        title: "Wallet opened",
        body: "Transfer funds into it to start trading.",
      });
      setSheet(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <ConnectionBanner />
      <ScrollView
        contentContainerStyle={{ paddingBottom: space.xxxl }}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync();
            setHidden((h) => !h);
          }}
          style={styles.balanceHead}
          hitSlop={8}
        >
          <Txt v="caption">Wallet Balance</Txt>
          <Ionicons
            name={hidden ? "eye-off-outline" : "eye-outline"}
            size={14}
            color={colors.textMute}
          />
        </Pressable>
        <Txt style={styles.balance} numberOfLines={1} adjustsFontSizeToFit>
          {money(total)}
        </Txt>

        {/* The same shortcuts as Home, plus Transfer, which only the wallet page offers. */}
        <View style={styles.actions}>
          <Action
            icon="arrow-down-circle-outline"
            label="Deposit"
            onPress={() => open("deposit")}
          />
          <Action
            icon="arrow-up-circle-outline"
            label="Withdraw"
            onPress={() => open("withdraw")}
          />
          <Action
            icon="swap-horizontal"
            label="Transfer"
            onPress={() => open("transfer")}
          />
          <Action
            icon="time-outline"
            label="History"
            onPress={() => router.push("/history")}
          />
          <Action
            icon="options-outline"
            label="Leverage"
            onPress={() =>
              router.push({
                pathname: "/settings",
                params: { focus: "leverage" },
              })
            }
          />
        </View>

        {cashId && depositOrders.some((o) => o.state !== "awaiting_utr") ? (
          <UpiOrders
            accountId={cashId}
            orders={depositOrders.filter((o) => o.state !== "awaiting_utr")}
            vpa={depositInfo?.vpa ?? null}
            qrUrl={depositInfo?.qrUrl ?? null}
            bank={depositInfo?.bank ?? null}
          />
        ) : null}

        {fiat ? (
          <Pressable style={styles.fiatRow} onPress={() => open("transfer")}>
            <Ionicons name="wallet-outline" size={16} color={colors.textDim} />
            <Txt v="small" style={{ flex: 1, fontSize: 13 }}>
              Fiat Wallet
            </Txt>
            <Txt
              style={{
                fontFamily: font.mono,
                fontSize: 13.5,
                color: colors.text,
              }}
            >
              {money(fiat.balance)}
            </Txt>
          </Pressable>
        ) : null}

        {/* The wallet being traded, with its live equity and margin. */}
        <View style={styles.card}>
          <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
            <Pressable
              onPress={() => open("switch")}
              hitSlop={6}
              style={{ flex: 1 }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
              >
                <Txt
                  style={{
                    fontFamily: font.semibold,
                    fontSize: 15.5,
                    color: colors.text,
                  }}
                >
                  {account ? walletLabel(account) : "—"}
                </Txt>
                <Ionicons
                  name="chevron-down"
                  size={15}
                  color={colors.textDim}
                />
              </View>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.sm,
                  marginTop: 6,
                }}
              >
                <Tag
                  label={
                    account?.accountType
                      ? ACCOUNT_TYPE_INFO[account.accountType].name
                      : "Standard"
                  }
                  tone="accent"
                />
                <Txt v="small" style={{ fontSize: 11.5 }}>
                  #{account?.number ?? "—"}
                </Txt>
              </View>
            </Pressable>
            <Pressable
              onPress={() => router.push("/settings")}
              hitSlop={8}
              style={styles.cardMenu}
            >
              <Ionicons
                name="options-outline"
                size={17}
                color={colors.textDim}
              />
            </Pressable>
          </View>

          <Txt style={styles.equity} numberOfLines={1} adjustsFontSizeToFit>
            {money(account?.equity)}
          </Txt>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.xl,
              marginTop: 2,
            }}
          >
            <Txt v="small" style={{ fontSize: 12 }}>
              Free {hidden ? HIDDEN : usd(account?.freeMargin)}
            </Txt>
            <Txt v="small" style={{ fontSize: 12 }}>
              Margin level{" "}
              {account?.marginLevel
                ? `${Number(account.marginLevel).toFixed(0)}%`
                : "—"}
            </Txt>
          </View>

          <View
            style={{ flexDirection: "row", gap: space.sm, marginTop: space.lg }}
          >
            <Button
              title="Invest more"
              icon="add"
              size="sm"
              style={{ flex: 1 }}
              onPress={() => open("transfer")}
            />
            {/* Reset picks a new balance: practice money only, so the demo wallet alone has it. */}
            {isDemo ? (
              <Button
                title="Reset"
                icon="refresh"
                tone="secondary"
                size="sm"
                style={{ flex: 1 }}
                onPress={() => open("reset")}
              />
            ) : null}
          </View>
        </View>

        {/* Open positions and pending orders on the wallet being traded. */}
        <View style={{ paddingHorizontal: space.lg, marginTop: space.xxl }}>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "open", label: "Positions", count: positions.length },
              {
                value: "pending",
                label: "Pending Orders",
                count: orders.length,
              },
            ]}
          />
        </View>

        {symbols.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Chip
              label="All assets"
              active={!symbol}
              onPress={() => setSymbol(null)}
            />
            {symbols.map((s) => (
              <Chip
                key={s}
                label={s}
                active={symbol === s}
                onPress={() => setSymbol(s)}
              />
            ))}
          </ScrollView>
        ) : null}

        {tab === "open" && shownPositions.length > 0 ? (
          <View style={styles.toolbar}>
            <Txt v="small" style={{ flex: 1, fontSize: 12 }}>
              Floating{" "}
              <Txt
                style={{
                  fontFamily: font.mono,
                  fontSize: 12.5,
                  color: pnlColor(account?.floatingPnl ?? "0"),
                }}
              >
                {hidden ? HIDDEN : usd(account?.floatingPnl, { sign: true })}
              </Txt>
            </Txt>
            <Button
              title="Close all"
              tone="sell"
              size="sm"
              loading={busy}
              onPress={closeAll}
            />
          </View>
        ) : null}

        <View style={{ paddingHorizontal: space.lg, marginTop: space.md }}>
          {tab === "open" ? (
            shownPositions.length ? (
              shownPositions.map((p) => (
                <PositionCard
                  key={p.id}
                  p={p}
                  onPress={() => setManagePos(p.id)}
                />
              ))
            ) : (
              <EmptyState
                icon="layers-outline"
                title="No content yet"
                body="Positions you open on this wallet show up here with their live P/L."
                action={
                  <Button
                    title="Browse markets"
                    icon="stats-chart"
                    onPress={() => router.push("/markets")}
                  />
                }
              />
            )
          ) : shownOrders.length ? (
            shownOrders.map((o) => (
              <OrderCard
                key={o.id}
                o={o}
                onPress={() => setManageOrder(o.id)}
              />
            ))
          ) : (
            <EmptyState
              icon="hourglass-outline"
              title="No pending orders"
              body="Limit and stop orders wait here until the market reaches your price."
            />
          )}
        </View>
      </ScrollView>

      {/* ---- sheets ---- */}

      <Sheet
        visible={sheet === "deposit"}
        onClose={() => setSheet(null)}
        title="Deposit"
        subtitle={
          depositMethod === "crypto" && depositInfo?.crypto
            ? "Send USDT from any wallet or exchange"
            : "Pay with any UPI app"
        }
        footer={
          kycBlocked ? (
            <Button
              title={
                kyc?.status === "pending"
                  ? "OK"
                  : kyc?.status === "rejected"
                    ? "Resubmit documents"
                    : "Verify identity"
              }
              icon={
                kyc?.status === "pending"
                  ? undefined
                  : "shield-checkmark-outline"
              }
              size="lg"
              onPress={() => {
                setSheet(null);
                if (kyc?.status !== "pending") router.push("/kyc");
              }}
            />
          ) : undefined
        }
      >
        {kycBlocked ? (
          <KycNotice action="deposit" status={kyc!.status} />
        ) : (
          <>
            {depositInfo?.crypto ? (
              <Segmented
                options={[
                  { value: "upi", label: "UPI / Bank" },
                  { value: "crypto", label: "Crypto (USDT)" },
                ]}
                value={depositMethod}
                onChange={(m) => {
                  setError(null);
                  setDepositMethod(m);
                }}
                style={{ marginBottom: space.lg }}
              />
            ) : null}
            {depositMethod === "crypto" && depositInfo?.crypto && cashId ? (
              <CryptoDeposit
                accountId={cashId}
                network={depositInfo.crypto.network}
                address={depositInfo.crypto.address}
                qrUrl={depositInfo.cryptoQrUrl ?? null}
                minUsd={depositInfo.cryptoMinUsd ?? depositInfo.minUsd}
                maxUsd={depositInfo.cryptoMaxUsd ?? null}
                onSubmitted={() => setSheet(null)}
              />
            ) : (
            <>
            <AmountPicker
              presets={[]}
              currency="$"
              value={amount}
              onChange={(v) => {
                // Dollars with at most two decimals.
                const [whole, ...rest] = v.split(".");
                setAmount(
                  rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole,
                );
              }}
              label="Enter amount (USD)"
              hint={
                depositInfo
                  ? `Min $${depositInfo.minUsd}${depositMaxUsd !== null ? ` · Max ${usd(String(depositMaxUsd))}` : ""} · $1 = ₹${depositInfo.inrPerUsd}`
                  : undefined
              }
            />
            {depositInfo && !depositInfo.enabled ? (
              <Txt
                v="small"
                color={colors.warn}
                style={{ marginTop: space.md }}
              >
                Deposits aren’t available right now. Please try again later.
              </Txt>
            ) : depositError ? (
              <Txt
                v="small"
                color={colors.down}
                style={{ marginTop: space.md }}
              >
                {depositError}
              </Txt>
            ) : validAmount &&
              depositPaise !== null &&
              cashId &&
              depositInfo ? (
              <>
                <View
                  style={[
                    styles.availRow,
                    { marginTop: space.lg, marginBottom: 0 },
                  ]}
                >
                  <Txt v="small">You pay</Txt>
                  <Txt
                    style={{
                      fontFamily: font.monoBold,
                      fontSize: 15,
                      color: colors.text,
                    }}
                  >
                    {inr(depositPaise)}
                  </Txt>
                </View>
                <View
                  style={[
                    styles.availRow,
                    { marginTop: space.sm, marginBottom: 0 },
                  ]}
                >
                  <Txt v="small">You get</Txt>
                  <Txt
                    style={{
                      fontFamily: font.mono,
                      fontSize: 13,
                      color: colors.text,
                    }}
                  >
                    {depositCredit ? usd(depositCredit) : "—"}
                  </Txt>
                </View>
                <UpiPayCard
                  // A new card per amount, so a half-filled form never carries over.
                  key={depositPaise}
                  style={{ marginTop: space.md }}
                  accountId={cashId}
                  order={currentDeposit}
                  amount={depositPaise}
                  vpa={depositInfo.vpa}
                  payee={depositInfo.payee}
                  qrUrl={depositInfo.qrUrl}
                  bank={depositInfo.bank}
                  ensureOrder={async () => (await ensureDeposit()).orderId}
                  onPayApp={() => void payDepositInApp()}
                  payBusy={busy}
                  onSubmitted={() => setSheet(null)}
                />
              </>
            ) : null}
            {error ? (
              <Txt
                v="small"
                color={colors.down}
                style={{ marginTop: space.md }}
              >
                {error}
              </Txt>
            ) : null}
            </>
            )}
            <Txt
              v="small"
              color={colors.textMute}
              style={{
                marginTop: space.md,
                fontSize: 11.5,
                lineHeight: 16,
                textAlign: "center",
              }}
            >
              Credited to your Fiat Wallet once confirmed · For trading in XN
              Markets only, no cash value
            </Txt>
          </>
        )}
      </Sheet>

      <Sheet
        visible={sheet === "withdraw"}
        onClose={() => setSheet(null)}
        title={
          reverify.sentTo
            ? "Confirm it's you"
            : showBankForm
            ? "Add bank account"
            : showCryptoForm
              ? "Add USDT address"
              : "Withdraw"
        }
        subtitle={
          reverify.sentTo
            ? `Withdrawing ${usd(withdrawAmount)} to ${destinationShort}`
            : showForm
            ? "Where your withdrawals are sent"
            : `Taken from ${withdrawFrom ? walletLabel(withdrawFrom) : "your wallet"}`
        }
        footer={
          reverify.sentTo ? (
            <Button
              title="Verify and withdraw"
              size="lg"
              icon="checkmark"
              disabled={reverifyCode.length !== REVERIFY_CODE_LENGTH}
              loading={busy}
              onPress={() => void submitWithdraw(reverifyCode)}
            />
          ) : showForm || destinations === undefined || routes === undefined ? undefined : (
            <Button
              title={
                !destination && destinations
                  ? isCryptoOut
                    ? "Add a USDT address to withdraw"
                    : "Add a bank account to withdraw"
                  : validWithdraw
                  ? `Withdraw ${usd(withdrawAmount)} to ${destinationShort}`
                  : overWithdraw
                    ? "Amount exceeds available"
                    : underWithdraw
                      ? `Minimum withdrawal is ${usd(minWithdraw)}`
                      : aboveWithdrawLimit && maxWithdrawLimit !== null
                        ? `Maximum withdrawal is ${usd(maxWithdrawLimit)}`
                        : "Enter an amount"
              }
              size="lg"
              disabled={!validWithdraw || !withdrawFrom || !destination}
              loading={busy}
              onPress={() => void submitWithdraw()}
            />
          )
        }
      >
        {reverify.sentTo ? (
          <>
            <ReverifyCode
              sentTo={reverify.sentTo}
              code={reverifyCode}
              onChange={setReverifyCode}
              onComplete={(c) => void submitWithdraw(c)}
              onResend={async () => {
                setError(null);
                try {
                  await reverify.sendCode();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
              onBack={() => {
                setError(null);
                setReverifyCode("");
                reverify.cancel();
              }}
              busy={busy}
            />
            {error ? (
              <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
                {error}
              </Txt>
            ) : null}
          </>
        ) : showCryptoForm ? (
          <>
            {cryptoPayouts?.length === 0 ? (
              <Txt
                v="small"
                style={{
                  marginBottom: space.lg,
                  fontSize: 12.5,
                  lineHeight: 18,
                }}
              >
                Add the USDT address you want to withdraw to. You get 1 USDT
                for every $1 withdrawn.
              </Txt>
            ) : null}
            <AddCryptoAddressForm
              onSaved={(id) => {
                setCryptoPayoutId(id);
                setAddingCrypto(false);
              }}
              onCancel={() => setAddingCrypto(false)}
            />
          </>
        ) : showBankForm ? (
          <>
            {payouts?.length === 0 ? (
              <Txt
                v="small"
                style={{
                  marginBottom: space.lg,
                  fontSize: 12.5,
                  lineHeight: 18,
                }}
              >
                Add the bank account you want to withdraw to. Check the details
                carefully: withdrawals go to this account.
              </Txt>
            ) : null}
            <AddBankAccountForm
              onSaved={(id) => {
                setPayoutId(id);
                setAddingBank(false);
              }}
              // Always a way back to the withdraw screen, even before any account is saved.
              onCancel={() => setAddingBank(false)}
            />
          </>
        ) : (
          <>
            <Txt v="caption" style={{ marginBottom: space.sm }}>
              Withdraw from
            </Txt>
            <Pressable
              style={styles.fromRow}
              onPress={() => {
                void Haptics.selectionAsync();
                setPickingFrom(true);
              }}
            >
              <Ionicons name="wallet-outline" size={18} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Txt
                  style={{
                    fontFamily: font.semibold,
                    fontSize: 14,
                    color: colors.text,
                  }}
                >
                  {withdrawFrom ? walletLabel(withdrawFrom) : "Select a wallet"}
                </Txt>
                {withdrawFrom ? (
                  <Txt v="small" style={{ fontSize: 11.5, marginTop: 2 }}>
                    Available {usd(withdrawFrom.available)} · #{withdrawFrom.number}
                  </Txt>
                ) : null}
              </View>
              <Txt v="label" color={colors.accent}>
                Change
              </Txt>
            </Pressable>
            {routes?.bank && routes.crypto ? (
              <Segmented
                options={[
                  { value: "bank", label: "Bank account" },
                  { value: "crypto", label: "Crypto (USDT)" },
                ]}
                value={method}
                onChange={(m) => {
                  setError(null);
                  setWithdrawAmount("");
                  setWithdrawMethod(m);
                }}
                style={{ marginBottom: space.lg }}
              />
            ) : null}
            {routes && !routes.bank ? (
              <Txt
                v="small"
                style={{ marginBottom: space.md, fontSize: 12, lineHeight: 17 }}
              >
                You deposited by crypto, so withdrawals are sent as USDT.
              </Txt>
            ) : null}
            {isCryptoOut && routes?.bank && routes.cryptoMax != null ? (
              <Txt
                v="small"
                style={{ marginBottom: space.md, fontSize: 12, lineHeight: 17 }}
              >
                You can withdraw up to {usd(routes.cryptoMax)} as USDT: what
                you deposited by crypto. The rest goes to your bank account.
              </Txt>
            ) : null}
            {isCryptoOut ? (
              cryptoPayouts ? (
                <View style={{ marginBottom: space.lg }}>
                  <CryptoAddressPicker
                    wallets={cryptoPayouts}
                    selectedId={cryptoPayout?.id ?? null}
                    onSelect={setCryptoPayoutId}
                    onAdd={() => setAddingCrypto(true)}
                    canAdd={cryptoPayouts.length < 5}
                  />
                </View>
              ) : null
            ) : payouts ? (
              <View style={{ marginBottom: space.lg }}>
                <BankAccountPicker
                  accounts={payouts}
                  selectedId={payout?.id ?? null}
                  onSelect={setPayoutId}
                  onAdd={() => setAddingBank(true)}
                  canAdd={payouts.length < 5}
                />
              </View>
            ) : null}
            <View style={styles.availRow}>
              <Txt v="small">Available to withdraw</Txt>
              <Txt
                style={{
                  fontFamily: font.mono,
                  fontSize: 13,
                  color: colors.text,
                }}
              >
                {usd(maxWithdraw)}
              </Txt>
            </View>
            <AmountPicker
              presets={WITHDRAW_PRESETS.filter(
                (p) => dec(p).lte(maxWithdraw) && dec(p).gte(minWithdraw),
              )}
              value={withdrawAmount}
              onChange={setWithdrawAmount}
              // Max only when the whole balance meets the minimum.
              max={dec(maxWithdraw).gte(minWithdraw) ? maxWithdraw : undefined}
              hint={
                dec(maxWithdraw).lt(minWithdraw)
                  ? `The minimum withdrawal is ${usd(minWithdraw)}; you have ${usd(maxWithdraw)} available.`
                  : isCryptoOut
                    ? `Min ${usd(minWithdraw)} · 1 USDT = $1`
                    : `Min ${usd(minWithdraw)}${depositInfo ? ` · $1 = ₹${depositInfo.withdrawInrPerUsd}` : ""}`
              }
            />
            {isCryptoOut && validWithdraw ? (
              <View
                style={[
                  styles.availRow,
                  { marginTop: space.lg, marginBottom: 0 },
                ]}
              >
                <Txt v="small">You receive</Txt>
                <Txt
                  style={{
                    fontFamily: font.mono,
                    fontSize: 13,
                    color: colors.text,
                  }}
                >
                  {Number(withdrawAmount).toFixed(2)} USDT
                </Txt>
              </View>
            ) : null}
            {!isCryptoOut && withdrawInr !== null && validWithdraw ? (
              <View
                style={[
                  styles.availRow,
                  { marginTop: space.lg, marginBottom: 0 },
                ]}
              >
                <Txt v="small">Rupee value</Txt>
                <Txt
                  style={{
                    fontFamily: font.mono,
                    fontSize: 13,
                    color: colors.text,
                  }}
                >
                  {inr(Math.round(Number(withdrawInr) * 100))}
                </Txt>
              </View>
            ) : null}
            <Txt
              v="small"
              style={{ marginTop: space.md, fontSize: 11.5, lineHeight: 16 }}
            >
              {withdrawFrom && withdrawFrom.kind !== "fiat"
                ? "From a trading wallet you can withdraw its free margin: margin held by open positions stays. "
                : ""}
              {isCryptoOut
                ? "USDT is sent on the network of the address you pick."
                : "The rupee value is worked out at the rate shown."}
            </Txt>
            {error ? (
              <Txt
                v="small"
                color={colors.down}
                style={{ marginTop: space.md }}
              >
                {error}
              </Txt>
            ) : null}
          </>
        )}
      </Sheet>

      <WalletPickerSheet
        visible={sheet === "withdraw" && pickingFrom}
        title="Withdraw from"
        wallets={withdrawSources}
        selectedId={withdrawFrom?.id ?? null}
        onPick={(id) => {
          setWithdrawFromId(id);
          setWithdrawAmount("");
        }}
        onClose={() => setPickingFrom(false)}
      />

      <TransferSheet
        visible={sheet === "transfer"}
        onClose={() => setSheet(null)}
        wallets={wallets}
        tradingMinUsd={depositInfo?.tradingMinUsd ?? null}
      />

      <AccountSwitcherSheet
        visible={sheet === "switch"}
        wallets={wallets}
        onClose={() => setSheet(null)}
        onCreate={() => open("newWallet")}
      />

      <Sheet
        visible={sheet === "reset"}
        onClose={() => setSheet(null)}
        title="Reset wallet"
        subtitle="Start over with a clean slate"
        footer={
          <Button
            title={`Reset to ${usd(resetTo)}`}
            tone="sell"
            size="lg"
            loading={busy}
            disabled={!/^\d+$/.test(resetTo) || Number(resetTo) <= 0}
            onPress={() =>
              run(
                () =>
                  convex.mutation(api.accounts.reset, {
                    accountId: accountId!,
                    balance: resetTo,
                  }),
                "Wallet reset",
              )
            }
          />
        }
      >
        <View
          style={[
            styles.info,
            { marginTop: 0, backgroundColor: colors.downDim },
          ]}
        >
          <Ionicons name="warning-outline" size={16} color={colors.down} />
          <Txt
            v="small"
            color={colors.text}
            style={{ flex: 1, lineHeight: 17, fontSize: 12 }}
          >
            All open positions on{" "}
            {account ? walletLabel(account) : "this wallet"} close at the last
            price and pending orders are cancelled. Your trade history stays.
          </Txt>
        </View>
        <Txt
          v="caption"
          style={{ marginTop: space.lg, marginBottom: space.sm }}
        >
          New balance
        </Txt>
        <AmountPicker
          presets={RESET_PRESETS}
          value={resetTo}
          onChange={setResetTo}
        />
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>

      <Sheet
        visible={sheet === "newWallet"}
        onClose={() => setSheet(null)}
        title="Open a wallet"
        subtitle={`You can have up to ${MAX_TRADING_WALLETS} trading wallets`}
        footer={
          <Button
            title={`Open ${ACCOUNT_TYPE_INFO[newType].name} wallet`}
            size="lg"
            loading={busy}
            disabled={!canOpenWallet(wallets)}
            onPress={createWallet}
          />
        }
      >
        <Txt v="caption" style={{ marginBottom: space.sm }}>
          Wallet type
        </Txt>
        <View style={{ gap: space.sm }}>
          {ACCOUNT_TYPES.map((t) => (
            <AccountTypeOption
              key={t}
              type={t}
              selected={t === newType}
              onPress={() => setNewType(t)}
            />
          ))}
        </View>
        <Txt v="small" style={{ marginTop: space.lg, lineHeight: 18 }}>
          A new wallet starts empty and trades on its own. Transfer funds into
          it from your Fiat Wallet, and its positions and history stay separate
          from your other wallets.
        </Txt>
        {error ? (
          <Txt v="small" color={colors.down} style={{ marginTop: space.md }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>

      <ManagePositionSheet
        positionId={managePos}
        onClose={() => setManagePos(null)}
      />
      <ManageOrderSheet
        orderId={manageOrder}
        onClose={() => setManageOrder(null)}
      />
    </View>
  );
}

/** One wallet type to pick from when opening a wallet, with what it costs to trade on. */
function AccountTypeOption({
  type,
  selected,
  onPress,
}: {
  type: AccountType;
  selected: boolean;
  onPress: () => void;
}) {
  const info = ACCOUNT_TYPE_INFO[type];
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={[
        styles.typeOption,
        selected && {
          borderColor: colors.accent,
          backgroundColor: colors.accentDim,
        },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Txt
          style={{
            fontFamily: font.semibold,
            fontSize: 14.5,
            color: colors.text,
          }}
        >
          {info.name}
        </Txt>
        <Txt v="small" style={{ marginTop: 3, fontSize: 12 }}>
          Spread from {info.spreadFrom} · {info.commission}
        </Txt>
        <Txt v="small" style={{ marginTop: 2, fontSize: 11.5 }}>
          {info.suitableFor}
          {info.minDeposit ? ` · ${info.minDeposit}` : ""}
        </Txt>
      </View>
      <Ionicons
        name={selected ? "checkmark-circle" : "ellipse-outline"}
        size={22}
        color={selected ? colors.accent : colors.textMute}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  balanceHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: space.lg,
  },
  balance: {
    fontFamily: font.monoBold,
    fontSize: 36,
    letterSpacing: -1.4,
    color: colors.text,
    textAlign: "center",
    marginTop: 6,
    paddingHorizontal: space.lg,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: space.xl,
    paddingHorizontal: space.md,
  },
  action: { alignItems: "center", flex: 1 },
  actionIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  fromRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    marginBottom: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  fiatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.xxl,
    marginHorizontal: space.lg,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  card: {
    marginTop: space.md,
    marginHorizontal: space.lg,
    padding: space.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardMenu: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  equity: {
    fontFamily: font.monoBold,
    fontSize: 28,
    letterSpacing: -1,
    color: colors.text,
    marginTop: space.lg,
  },
  chips: { gap: space.sm, paddingHorizontal: space.lg, marginTop: space.md },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    marginTop: space.md,
  },
  info: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.accentDim,
  },
  typeOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  availRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.md,
  },
});
