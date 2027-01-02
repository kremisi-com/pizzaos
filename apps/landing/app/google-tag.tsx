import Script from "next/script";
import type { ReactElement } from "react";
import { googleTagId } from "../src/features/home/acquisition-analytics";

export { googleTagId };

export function createGoogleTagInitScript(tagId: string): string {
  return `
window.dataLayer = window.dataLayer || [];
function gtag(){window.dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${tagId}');
(window.pizzaosAcquisitionQueue || []).forEach(function(event) { gtag('event', event.name, event.parameters); });
window.pizzaosAcquisitionQueue = [];
`;
}

export function GoogleTag(): ReactElement | null {
  if (process.env.PIZZAOS_RELEASE_TARGET === "production") return null;
  return (
    <>
      <Script
        async
        src={`https://www.googletagmanager.com/gtag/js?id=${googleTagId}`}
        strategy="afterInteractive"
      />
      <Script
        id="pizzaos-google-tag"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: createGoogleTagInitScript(googleTagId),
        }}
      />
    </>
  );
}
