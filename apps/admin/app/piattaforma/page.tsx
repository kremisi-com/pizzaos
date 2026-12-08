import { OperationalPage } from "@/composition/operational-page";
import { PlatformPage } from "@/composition/restaurant-onboarding-pages";

export default function RestaurantPlatformPage() {
  return <OperationalPage surface="admin" section="platform"><PlatformPage /></OperationalPage>;
}
