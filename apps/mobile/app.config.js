// Extends app.json. Expo inlines EXPO_PUBLIC_* env vars only in app code, never in node_modules,
// so @clerk/expo cannot read process.env.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID in a release build.
// It reads Constants.expoConfig.extra first, so the client ID is passed through here.
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID,
  },
});
