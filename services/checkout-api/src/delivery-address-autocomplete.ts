import type { DeliveryAddressSuggestion, IndividualStore } from "@pizzaos/domain";

export interface DeliveryAddressAutocomplete {
  search(query: string, store: Pick<IndividualStore, "id" | "latitude" | "longitude">): Promise<DeliveryAddressSuggestion[]>;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Google Places stays server-side; callers keep the existing delivery-point contract. */
export function createGoogleAddressAutocomplete(apiKey: string): DeliveryAddressAutocomplete {
  return {
    async search(query, store) {
      const signal = AbortSignal.timeout(5000);
      const headers = { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey };
      const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST", headers, signal, redirect: "error",
        body: JSON.stringify({ input: query, languageCode: "it", regionCode: "it",
          includedPrimaryTypes: ["street_address", "route", "premise", "subpremise"],
          locationBias: { circle: { center: { latitude: store.latitude, longitude: store.longitude }, radius: 50000 } }
        })
      });
      if (!response.ok) throw new Error("Ricerca indirizzi non disponibile.");
      const body = record(await response.json());
      if (!body || (body.suggestions !== undefined && !Array.isArray(body.suggestions))) {
        throw new Error("Risposta della ricerca indirizzi non valida.");
      }
      const predictions = new Map<string, Record<string, unknown>>();
      for (const item of (body.suggestions ?? []) as unknown[]) {
        const prediction = record(record(item)?.placePrediction);
        if (prediction && typeof prediction.placeId === "string" && prediction.placeId && !predictions.has(prediction.placeId)) {
          predictions.set(prediction.placeId, prediction);
        }
        if (predictions.size === 5) break;
      }
      const suggestions = await Promise.all([...predictions].map(async ([placeId, prediction]): Promise<DeliveryAddressSuggestion | undefined> => {
        const text = record(prediction.text)?.text;
        if (typeof text !== "string" || !text.trim() || text.length > 500) return;
        const types = Array.isArray(prediction.types) ? prediction.types : [];
        if (types.includes("route") && !types.includes("street_address") && !types.includes("premise") && !types.includes("subpremise")) {
          return { kind: "street", text };
        }
        if (!types.some(type => ["street_address", "premise", "subpremise"].includes(String(type)))) return;
        const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
        url.searchParams.set("languageCode", "it");
        const details = await fetch(url, { headers: { ...headers,
          "X-Goog-FieldMask": "formattedAddress,addressComponents,location"
        }, signal, redirect: "error" });
        if (!details.ok) throw new Error("Ricerca indirizzi non disponibile.");
        const place = record(await details.json());
        if (!place || !Array.isArray(place.addressComponents)) throw new Error("Risposta della ricerca indirizzi non valida.");
        const components = place.addressComponents;
        const hasComponent = (type: string) => components.some(component => {
          const value = record(component);
          return Array.isArray(value?.types) && value.types.includes(type) && typeof value.longText === "string" && value.longText.trim();
        });
        if (!hasComponent("route")) return;
        const formatted = typeof place.formattedAddress === "string" ? place.formattedAddress.trim() : "";
        if (!formatted || formatted.length > 500) return;
        if (!hasComponent("street_number")) return { kind: "street", text: formatted };
        const location = record(place.location);
        const latitude = location?.latitude, longitude = location?.longitude;
        if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
          typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return;
        return { kind: "address", text: formatted, latitude, longitude };
      }));
      const usable = suggestions.filter((value): value is DeliveryAddressSuggestion => value !== undefined);
      return [...new Map(usable.map(value => [value.text, value])).values()];
    }
  };
}
