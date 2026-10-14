import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info' | 'warn';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
}

interface ToastState {
  items: ToastItem[];
  push: (t: Omit<ToastItem, 'id'>) => void;
  dismiss: (id: number) => void;
}

let seq = 1;

export const useToasts = create<ToastState>((set) => ({
  items: [],
  push: (t) => {
    const id = seq++;
    // Keep the stack short: newest two.
    set((s) => ({ items: [...s.items.slice(-1), { ...t, id }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), 3800);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));

export const toast = (t: Omit<ToastItem, 'id'>) => useToasts.getState().push(t);
