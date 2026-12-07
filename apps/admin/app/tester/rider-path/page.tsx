import { OperationalPage } from "@/composition/operational-page";
import { RiderPathTesterPageContent } from "@/composition/rider-path-tester-page";

export default function RiderPathTesterPage() {
  return <OperationalPage surface="admin"><RiderPathTesterPageContent /></OperationalPage>;
}
