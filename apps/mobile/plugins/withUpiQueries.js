// Lets the app see UPI apps (PhonePe, Google Pay, Paytm, BHIM…) on Android 11+, so upi://pay links
// open the UPI app chooser. Adds <queries><intent>VIEW upi://</intent></queries> to the manifest.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withUpiQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.queries = manifest.queries ?? [{}];
    const q = manifest.queries[0];
    q.intent = q.intent ?? [];
    const has = q.intent.some((i) => (i.data ?? []).some((d) => d.$?.['android:scheme'] === 'upi'));
    if (!has) q.intent.push({ action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }], data: [{ $: { 'android:scheme': 'upi' } }] });
    return cfg;
  });
};
