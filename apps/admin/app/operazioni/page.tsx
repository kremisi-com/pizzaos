import IndividualOperationsPage, { type OperationsSearchParams } from "./operations";

export default function Page({ searchParams }: { searchParams: OperationsSearchParams }) {
  return <IndividualOperationsPage searchParams={searchParams} />;
}
