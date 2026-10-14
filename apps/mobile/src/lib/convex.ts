import { ConvexReactClient } from 'convex/react';
import { api } from '@protrade/backend/convex/_generated/api';

export { api };

export const CONVEX_URL = process.env.EXPO_PUBLIC_CONVEX_URL ?? '';

/** One client for the whole app: queries stay live over its WebSocket and reconnect on their own. */
export const convex = new ConvexReactClient(CONVEX_URL, { unsavedChangesWarning: false });

let keyCounter = 0;
export const idempotencyKey = () =>
  `${Date.now().toString(36)}-${(keyCounter++).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Unique per app install; identifies this device's presence heartbeats. */
export const newClientId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
