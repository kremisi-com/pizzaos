/** Presentation only. The server verifies the host, session and permissions. */
export function isOperationalSandbox() {
  return typeof document !== "undefined" && document.body.dataset.sandboxOperational === "1";
}
