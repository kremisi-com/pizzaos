import type { RiderPositionSample, RiderTrackingApi } from "@pizzaos/domain";

export type SharingStatus = "waiting" | "sharing" | "unavailable";
const sendInterval = 5_000;
const freshInterval = 15_000;

/** Publishes only the newest fix while the page is visible and connected. */
export function shareRiderPosition(
  api: RiderTrackingApi,
  version: string,
  initialSequence: number,
  feedback: (status: SharingStatus) => void,
  onSuperseded: () => void,
): () => void {
  const gps = navigator.geolocation;
  if (!gps) {
    feedback("unavailable");
    return () => undefined;
  }
  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 8_000 };
  let generation = 0;
  let watch: number | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let sendTimer: ReturnType<typeof setTimeout> | undefined;
  let nextSend = 0;
  let newest: { timestamp: number; coordinates: Pick<RiderPositionSample, "latitude" | "longitude" | "accuracy"> } | undefined;
  let sequence = initialSequence;
  let sending = false;
  let lastFix = -Infinity;
  let disposed = false;
  let denied = false;
  const visible = () => !disposed && !denied && document.visibilityState === "visible" && navigator.onLine;

  function flush() {
    if (sending || !visible() || !newest) return;
    clearTimeout(sendTimer);
    const wait = nextSend - performance.now();
    if (wait > 0) {
      sendTimer = setTimeout(flush, wait);
      return;
    }
    const fix = newest;
    newest = undefined;
    if (Date.now() - fix.timestamp > freshInterval) return;
    const owner = generation;
    const sent = ++sequence;
    nextSend = performance.now() + sendInterval;
    sending = true;
    void api.publish({ version, sequence: sent, ...fix.coordinates }).then(() => {
      if (owner === generation && visible()) feedback("sharing");
    }).catch(async () => {
      if (owner !== generation || !visible()) return;
      try {
        const current = await api.current();
        if (owner !== generation || !visible()) return;
        if (current.version !== version || !current.active) {
          dispose();
          onSuperseded();
        } else {
          sequence = Math.max(sequence, current.active.sequence);
          feedback(current.active.sequence >= sent ? "sharing" : "unavailable");
        }
      } catch {
        if (owner === generation && visible()) feedback("unavailable");
      }
    }).finally(() => {
      sending = false;
      flush();
    });
  }

  function accept(owner: number, position: GeolocationPosition) {
    if (owner !== generation || !visible() || position.timestamp <= lastFix || Date.now() - position.timestamp > freshInterval) return;
    const { latitude, longitude, accuracy } = position.coords;
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180
      || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100) {
      feedback("unavailable");
      return;
    }
    lastFix = position.timestamp;
    newest = { timestamp: position.timestamp, coordinates: { latitude, longitude, accuracy } };
    requestWhenStationary(owner);
    flush();
  }

  function problem(owner: number, error: GeolocationPositionError) {
    if (owner !== generation || !visible()) return;
    feedback("unavailable");
    if (error.code === 1) {
      denied = true;
      suspend();
    }
  }

  function requestWhenStationary(owner: number) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (owner !== generation || !visible()) return;
      requestWhenStationary(owner);
      gps.getCurrentPosition(position => accept(owner, position), error => problem(owner, error), options);
    }, freshInterval);
  }

  function suspend() {
    generation++;
    if (watch !== undefined) gps.clearWatch(watch);
    watch = undefined;
    clearTimeout(refreshTimer);
    clearTimeout(sendTimer);
    newest = undefined;
  }

  function sync() {
    if (!visible()) {
      suspend();
      feedback("unavailable");
    } else if (watch === undefined) {
      const owner = generation;
      lastFix = -Infinity;
      feedback("waiting");
      watch = gps.watchPosition(position => accept(owner, position), error => problem(owner, error), options);
      requestWhenStationary(owner);
    }
  }

  function dispose() {
    disposed = true;
    suspend();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("online", sync);
    window.removeEventListener("offline", sync);
    window.removeEventListener("pagehide", suspend);
    window.removeEventListener("pageshow", sync);
  }

  document.addEventListener("visibilitychange", sync);
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", sync);
  sync();
  return dispose;
}
