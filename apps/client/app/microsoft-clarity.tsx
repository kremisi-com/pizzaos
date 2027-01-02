import Script from "next/script";
import { clarityProjectIdEnvName, createClarityComponent } from "@pizzaos/ui";

export { clarityProjectIdEnvName, createMicrosoftClarityBootstrapScript } from "@pizzaos/ui";

export const MicrosoftClarity = createClarityComponent(Script, () =>
  process.env.PIZZAOS_RELEASE_TARGET === "production" ? undefined : process.env[clarityProjectIdEnvName]);
