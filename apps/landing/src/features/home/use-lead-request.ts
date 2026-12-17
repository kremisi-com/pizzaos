import { useRef } from "react";
import type { SiteAttribution } from "@pizzaos/domain";

export function useLeadRequest(attribution?: SiteAttribution) {
  const last = useRef<{ fields: string; body: URLSearchParams } | undefined>(
    undefined,
  );
  function prepare(fields: Record<string, string>) {
    const snapshot = JSON.stringify(fields);
    if (last.current?.fields !== snapshot) {
      const body = new URLSearchParams(fields);
      body.set("requestId", crypto.randomUUID());
      if (attribution) body.set("attribution", JSON.stringify(attribution));
      last.current = { fields: snapshot, body };
    }
    return last.current.body;
  }
  prepare.reset = () => {
    last.current = undefined;
  };
  return prepare;
}
