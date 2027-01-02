import Script from "next/script";
import type { ReactElement } from "react";

export const googleTagId = "G-CSKKSEV8MG";

export function createGoogleTagInitScript(tagId: string): string {
  return `
window.dataLayer = window.dataLayer || [];
function gtag(){window.dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${tagId}');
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
        id="pizzaos-admin-google-tag"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: createGoogleTagInitScript(googleTagId),
        }}
      />
    </>
  );
}
