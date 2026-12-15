import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { convex } from './convex';

/** How long the connection must be gone before we say so; hides Wi-Fi ↔ mobile data handovers. */
const OFFLINE_DELAY_MS = 2000;

interface NetState {
  /** The first reading is in, so `offline` can be trusted. */
  checked: boolean;
  /** This device has no working internet connection (not: our servers are down). */
  offline: boolean;
}

export const useNet = create<NetState>(() => ({ checked: false, offline: false }));

let network: Network.NetworkState | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function looksOffline(): boolean {
  if (!network) return false;
  if (network.type === Network.NetworkStateType.NONE) return true;
  // The system can be wrong about the rest (e.g. networks that block its connectivity check),
  // so an open connection to our own backend overrules it.
  const unreachable = network.isConnected === false || network.isInternetReachable === false;
  return unreachable && !convex.connectionState().isWebSocketConnected;
}

function evaluate() {
  if (!looksOffline()) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (useNet.getState().offline) useNet.setState({ offline: false });
    return;
  }
  if (useNet.getState().offline || timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (looksOffline()) useNet.setState({ offline: true });
  }, OFFLINE_DELAY_MS);
}

/** Reads the network state again. Changes also arrive on their own; this is for "Try again" and app resume. */
export async function recheckNetwork(): Promise<void> {
  try {
    network = await Network.getNetworkStateAsync();
  } catch {
    network = null; // Unknown: never block the app on it.
  }
  evaluate();
}

/** Starts watching the connection; returns the cleanup. */
export function watchNetwork(): () => void {
  const net = Network.addNetworkStateListener((state) => {
    network = state;
    evaluate();
  });
  const app = AppState.addEventListener('change', (s) => {
    if (s === 'active') void recheckNetwork();
  });
  const stopSocket = convex.subscribeToConnectionState(evaluate);
  void recheckNetwork().then(() => {
    // Opened without any network: show the offline page right away instead of after the delay.
    useNet.setState({ checked: true, offline: network?.type === Network.NetworkStateType.NONE });
  });
  return () => {
    net.remove();
    app.remove();
    stopSocket();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** Resolves once the device is online (immediately if it already is). */
export function whenOnline(): Promise<void> {
  if (!useNet.getState().offline) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useNet.subscribe((s) => {
      if (s.offline) return;
      stop();
      resolve();
    });
  });
}
