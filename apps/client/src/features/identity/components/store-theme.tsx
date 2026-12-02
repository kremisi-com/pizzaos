"use client";

import type { IndividualStore } from "@pizzaos/domain";
import { createContext, useContext, useLayoutEffect } from "react";

export type ClientThemeStore = Pick<IndividualStore, "id" | "clientPalette">;
export const StoreThemeContext = createContext<((store: ClientThemeStore | null) => () => void) | null>(null);

/** Publish the active feature's authoritative catalog to the app-wide theme. */
export function useStoreClientTheme(store: ClientThemeStore | null | undefined): void {
  const publish = useContext(StoreThemeContext);
  const id = store?.id;
  const primary = store?.clientPalette?.primary;
  const secondary = store?.clientPalette?.secondary;
  useLayoutEffect(() => publish?.(id ? { id, clientPalette: primary && secondary ? { primary, secondary } : null } : null), [publish, id, primary, secondary]);
}
