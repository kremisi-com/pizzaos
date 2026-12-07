import { useEffect, useState } from "react";
import { validCoordinates, type Coordinates } from "../rider-path";

interface PositionResult {
  position: Coordinates | null;
}

export function useRiderPosition(key: string | null): PositionResult | null {
  const [lookup, setLookup] = useState<{ key: string | null; result: PositionResult | null }>({ key, result: null });
  if (lookup.key !== key) setLookup({ key, result: null });

  useEffect(() => {
    if (key === null) return;
    let active = true;
    const finish = (position: Coordinates | null) => {
      if (active) setLookup(current => current.key === key ? { key, result: { position } } : current);
    };
    if (!navigator.geolocation) {
      finish(null);
    } else {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        const { latitude, longitude } = coords;
        const position = { latitude, longitude };
        finish(validCoordinates(position) ? position : null);
      }, () => finish(null), { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 });
    }
    return () => { active = false; };
  }, [key]);

  return lookup.key === key ? lookup.result : null;
}
