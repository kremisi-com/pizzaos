"use client";

import { createContext, useContext, useEffect, type RefObject } from "react";

export type ToastTone = "error" | "success" | "info";
export interface AdminToastContextValue {
  showToast: (message: string, tone?: ToastTone) => void;
  setToastTarget?: (target: HTMLElement | null) => void;
}

/** Shared UI notification boundary. The application composition supplies the provider. */
export const AdminToastContext = createContext<AdminToastContextValue>({ showToast: () => {} });

export function useAdminToast() {
  return useContext(AdminToastContext).showToast;
}

/** Keep notifications inside the modal's interactive top layer. */
export function useAdminToastTarget(target: RefObject<HTMLElement | null>) {
  const { setToastTarget } = useContext(AdminToastContext);
  useEffect(() => {
    setToastTarget?.(target.current);
    return () => setToastTarget?.(null);
  }, [setToastTarget, target]);
}
