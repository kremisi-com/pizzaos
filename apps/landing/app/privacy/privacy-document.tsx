"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { IUBENDA_EMBED_CLASS, IUBENDA_SCRIPT_SRC, POLICY_LINKS } from "@/features/home/policy-links";

export function PrivacyDocument() {
  const link = useRef<HTMLAnchorElement>(null);
  const [ready, setReady] = useState(false);
  const { privacy } = POLICY_LINKS;

  useEffect(() => {
    const anchor = link.current;
    if (!ready || !anchor) return;
    // The widget loads its own handler asynchronously. Try once and keep
    // the real link usable if the handler is late or the CDN is blocked.
    const timer = window.setTimeout(() => {
      const retainPage = (event: MouseEvent) => event.preventDefault();
      anchor.addEventListener("click", retainPage);
      anchor.click();
      anchor.removeEventListener("click", retainPage);
    }, 1000);
    const cancel = () => window.clearTimeout(timer);
    anchor.addEventListener("click", cancel, true);
    return () => {
      cancel();
      anchor.removeEventListener("click", cancel, true);
    };
  }, [ready]);

  return (
    <>
      <a ref={link} href={privacy.href} className={IUBENDA_EMBED_CLASS} title={privacy.title}>
        {privacy.label}
      </a>
      <Script id="iubenda-embed" src={IUBENDA_SCRIPT_SRC} onReady={() => setReady(true)} />
    </>
  );
}
