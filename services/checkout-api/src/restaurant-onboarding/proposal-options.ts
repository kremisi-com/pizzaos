import type { Pool } from "pg";
import type { IndividualActor } from "@pizzaos/domain";
import type { OperationalEmailOptions } from "../operational-emails";
export interface ProposalOptions {
  ordering?: Pick<import("../ordering-contract").OrderingService, "stores">;
  pool: Pool;
  superadmin(actor: IndividualActor): void;
  adminOrigin?: string;
  proposalSecret?: string;
  superadminEmails: string[];
  email?: OperationalEmailOptions;
  paymentsDisabled?: boolean;
  checkout(ownerId: string, registrationId?: string, revision?: string): Promise<{ url: string }>;
}
