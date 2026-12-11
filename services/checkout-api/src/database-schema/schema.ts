import { readFile } from "node:fs/promises";
import { entityOrderingSchemaSql } from "../entity-ordering-repository";
import { imageGenerationSchemaSql } from "../image-generation/schema";
import { customerProfileSchemaSql } from "../customer-profile";
import { engagementSchemaSql } from "../customer-engagement/repository";
import { mcpOAuthSchemaSql } from "../mcp/oauth-schema";
import { assistedCartSchemaSql } from "../mcp/customer/repository";
import { platformIntegrationSchemaSql, platformLegacyOperationSchemaSql } from "../platform-integrations";
import { phoneVerificationSchemaSql } from "../phone-verification";
import { analyticsWarehouseSourceSchemaSql } from "../analytics-warehouse/source-schema";
import { analyticsProposalSchemaSql } from "../analytics-warehouse/proposal-schema";

export async function databaseSchemaSql(): Promise<string> {
  return [await readFile(new URL("../schema.sql", import.meta.url), "utf8"), entityOrderingSchemaSql,
    imageGenerationSchemaSql, customerProfileSchemaSql, engagementSchemaSql, mcpOAuthSchemaSql, assistedCartSchemaSql,
    platformIntegrationSchemaSql, platformLegacyOperationSchemaSql, phoneVerificationSchemaSql,
    analyticsWarehouseSourceSchemaSql, analyticsProposalSchemaSql].join("\n");
}
