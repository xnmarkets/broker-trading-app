"use client";

import { createContext, useContext } from "react";
import { can as canRole, type Permission, type Role } from "@protrade/backend/convex/admin/permissions";
import type { FunctionReturnType } from "@/lib/convex";
import type { api } from "@/lib/convex";

export type MeOk = Extract<FunctionReturnType<typeof api.admin.me.me>, { status: "ok" }>;

const MeContext = createContext<MeOk | null>(null);
export const MeProvider = MeContext.Provider;

/** The signed-in admin. Only valid inside the console (after the admin gate). */
export function useMe() {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the console");
  return { ...me, can: (p: Permission) => canRole(me.role as Role, p) };
}
