import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import type { DeliveryVehicle } from "@pizzaos/domain";

type Point = { latitude: number; longitude: number };
const coordinates = ({ latitude, longitude }: Point) => ({ lat: latitude, lng: longitude });
let configured = false;

export async function createGoogleDeliveryMap(container: HTMLElement, destination: Point, origin: Point, signal: AbortSignal) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
  const mapId = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID;
  if (!key || !mapId) throw new Error("Missing browser map configuration");
  if (!configured) {
    setOptions({ key, v: "weekly", language: "it", region: "IT", authReferrerPolicy: "origin" });
    configured = true;
  }
  const [{ Map }, { AdvancedMarkerElement, PinElement }] = await Promise.all([importLibrary("maps"), importLibrary("marker")]);
  signal.throwIfAborted();
  const start = coordinates(origin);
  const end = coordinates(destination);
  const map = new Map(container, { mapId, center: end, zoom: 15, maxZoom: 18,
    streetViewControl: false, mapTypeControl: false, fullscreenControl: false, gestureHandling: "cooperative" });
  const rider = new AdvancedMarkerElement({ map, position: start, title: "Rider" });
  rider.append(new PinElement({ background: "#0A384F", borderColor: "#0A384F", glyphColor: "#fff" }));
  const home = new AdvancedMarkerElement({ map, position: end, title: "Destinazione" });
  home.append(new PinElement({ background: "#CF5430", borderColor: "#9E361D", glyphColor: "#fff" }));
  map.fitBounds({
    south: Math.min(start.lat, end.lat), north: Math.max(start.lat, end.lat),
    west: Math.min(start.lng, end.lng), east: Math.max(start.lng, end.lng),
  }, 42);
  let lines: google.maps.Polyline[] = [];

  function draw(route?: google.maps.routes.Route) {
    for (const line of lines) line.setMap(null);
    lines = route?.createPolylines({ polylineOptions: { strokeColor: "#0A384F", strokeOpacity: 0.9, strokeWeight: 5 } }) ?? [];
    for (const line of lines) line.setMap(map);
  }

  return {
    move(point: Point) { rider.position = coordinates(point); },
    async route(point: Point, vehicle: DeliveryVehicle) {
      const { Route } = await importLibrary("routes");
      signal.throwIfAborted();
      const { routes } = await Route.computeRoutes({
        origin: coordinates(point), destination: end,
        travelMode: vehicle === "bike" ? "BICYCLING" : "DRIVING",
        fields: ["path", "durationMillis", "warnings"],
      });
      return routes?.[0];
    },
    draw,
    dispose() {
      draw();
      rider.map = null;
      home.map = null;
      container.replaceChildren();
    },
  };
}

export type GoogleDeliveryMap = Awaited<ReturnType<typeof createGoogleDeliveryMap>>;
