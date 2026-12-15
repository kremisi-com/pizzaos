import { reportFailure, runBrowserSuite, verifyPilotReport } from "./run-pnpm-commands.mjs";

// Both suites use Next's generated types. Preserve each app's configuration in sequence.
try {
  verifyPilotReport(await runBrowserSuite("individual"), "pilot-pickup");
  verifyPilotReport(await runBrowserSuite("pilot-extensions"), "pilot-delivery");
} catch (error) {
  reportFailure(error);
}
