import { OperationalPage } from "@/composition/operational-page";
import { RiderPathTester } from "@/features/rider-path-tester";

export default function RiderPathTesterPage() {
  return <OperationalPage surface="admin"><RiderPathTester /></OperationalPage>;
}
