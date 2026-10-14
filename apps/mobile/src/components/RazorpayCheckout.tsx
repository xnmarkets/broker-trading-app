import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { inr } from '@/lib/pro';
import { colors, font, space } from '@/theme';
import { IconButton, Txt } from './ui';

export interface CheckoutOrder {
  orderId: string;
  amount: number;
  currency: 'INR';
  keyId: string;
  description: string;
  callbackUrl: string;
}

export type CheckoutResult =
  | { status: 'paid' }
  | { status: 'pending' | 'failed' | 'error'; message: string }
  | { status: 'dismissed' };

/**
 * Razorpay Standard Checkout inside a WebView, in redirect mode: bank and 3-D Secure pages open in
 * the same view, and Razorpay posts the result to our backend (which verifies it). We close when the
 * backend sends the view to /razorpay/done. UPI app links are handed to Android.
 */
export function RazorpayCheckout({ order, onResult }: { order: CheckoutOrder | null; onResult: (r: CheckoutResult) => void }) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const finished = useRef(false);

  const finish = (r: CheckoutResult) => {
    if (finished.current) return;
    finished.current = true;
    onResult(r);
  };

  const doneUrl = order ? order.callbackUrl.replace(/\/callback$/, '/done') : '';

  const handleUrl = (url: string): boolean => {
    if (doneUrl && url.startsWith(doneUrl)) {
      const q = queryParams(url);
      if (q.status === 'paid') finish({ status: 'paid' });
      else finish({ status: q.status === 'pending' ? 'pending' : 'failed', message: q.message ?? 'The payment didn’t go through.' });
      return false;
    }
    if (/^(https?|about|data|blob):/i.test(url)) return true;
    // upi://, tez://, phonepe://, intent://… — open the payment app.
    void Linking.openURL(intentToScheme(url)).catch(() => {});
    return false;
  };

  return (
    <Modal
      visible={order !== null}
      animationType="slide"
      onShow={() => {
        finished.current = false;
        setLoading(true);
      }}
      onRequestClose={() => finish({ status: 'dismissed' })}>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Ionicons name="lock-closed" size={15} color={colors.up} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }}>
              {order ? `Pay ${inr(order.amount)}` : 'Payment'}
            </Txt>
            <Txt v="small" style={{ fontSize: 11.5 }}>
              Secure checkout by Razorpay
            </Txt>
          </View>
          <IconButton name="close" onPress={() => finish({ status: 'dismissed' })} />
        </View>
        {order ? (
          <WebView
            source={{ html: checkoutHtml(order), baseUrl: 'https://checkout.razorpay.com/' }}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={(req) => handleUrl(req.url)}
            onNavigationStateChange={(nav: WebViewNavigation) => {
              if (doneUrl && nav.url.startsWith(doneUrl)) handleUrl(nav.url);
            }}
            onLoadEnd={() => setLoading(false)}
            onMessage={(e: WebViewMessageEvent) => {
              let msg: { type: string; message?: string };
              try {
                msg = JSON.parse(e.nativeEvent.data);
              } catch {
                return;
              }
              if (msg.type === 'dismiss') finish({ status: 'dismissed' });
              else if (msg.type === 'error') finish({ status: 'error', message: msg.message ?? 'Checkout couldn’t open.' });
              else if (msg.type === 'opened') setLoading(false);
            }}
            style={{ flex: 1, backgroundColor: colors.bg }}
            containerStyle={{ backgroundColor: colors.bg }}
          />
        ) : null}
        {loading ? (
          <View style={styles.loading} pointerEvents="none">
            <ActivityIndicator color={colors.accent} />
            <Txt v="small" style={{ marginTop: space.md }}>
              Opening Razorpay…
            </Txt>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

/** Query string of a URL (React Native's URL has no searchParams). */
function queryParams(url: string): Record<string, string | undefined> {
  const q = url.split('#')[0]!.split('?')[1] ?? '';
  const out: Record<string, string> = {};
  for (const part of q.split('&')) {
    if (!part) continue;
    const [k, v = ''] = part.split('=');
    out[decodeURIComponent(k!)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  return out;
}

/** Android intent:// links carry the real scheme inside; Linking can only open the plain form. */
function intentToScheme(url: string): string {
  const m = url.match(/^intent:\/\/(.*?)#Intent;(.*)end;?$/);
  if (!m) return url;
  const scheme = m[2]!.match(/(?:^|;)scheme=([^;]+)/)?.[1];
  return scheme ? `${scheme}://${m[1]}` : url;
}

function checkoutHtml(o: CheckoutOrder): string {
  const options = {
    key: o.keyId,
    order_id: o.orderId,
    amount: o.amount,
    currency: o.currency,
    name: 'XN Markets',
    description: o.description,
    redirect: true,
    callback_url: o.callbackUrl,
    theme: { color: colors.accentStrong, backdrop_color: colors.bg },
    retry: { enabled: true },
  };
  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:${colors.bg}}</style></head>
<body>
<script>
function send(m){ window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
function fail(){ send({ type: 'error', message: 'Couldn’t load Razorpay. Check your internet connection.' }); }
</script>
<script src="https://checkout.razorpay.com/v1/checkout.js" onerror="fail()"></script>
<script>
(function () {
  if (!window.Razorpay) return fail();
  var options = ${JSON.stringify(options)};
  options.modal = { ondismiss: function () { send({ type: 'dismiss' }); }, confirm_close: true, backdropclose: false };
  try {
    new Razorpay(options).open();
    send({ type: 'opened' });
  } catch (e) {
    send({ type: 'error', message: String((e && e.message) || e) });
  }
})();
</script>
</body></html>`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  loading: { position: 'absolute', top: 120, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
