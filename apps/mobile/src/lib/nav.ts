import { router } from 'expo-router';

/** Back when there is history; otherwise (opened from a deep link) go to Home. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
