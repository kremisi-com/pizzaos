export interface StoreCopyOptions {
  menu: boolean;
  photos: boolean;
  promotions: boolean;
  schedule: boolean;
  delivery: boolean;
  branding: boolean;
}

export type CommercialStore =
  | { environment: "sandbox"; id: string; name: string; linked: boolean }
  | { environment: "production"; id: string; name: string; status: string };

export type DemoTransferRequest =
  | { mode: "preview"; options: StoreCopyOptions }
  | { mode: "status"; requestId: string }
  | { mode: "apply"; requestId: string; revision: string; options: StoreCopyOptions;
      ownershipVerified: true; promotionsVerified: boolean };

export type DemoTransferResult =
  | { status: "preview"; revision: string; name: string; ownerEmail: string; address: string;
      existing: string | null; products: number; promotions: string[] }
  | { status: "absent" }
  | { status: "created" | "linked"; storeId: string; name: string };

export type StoreCopyDestination = "sandbox" | "production";
export function copyDestinations(source: import("./release-target").ReleaseTarget): StoreCopyDestination[] {
  return source === "pilot" ? ["sandbox", "production"] : source === "sandbox" ? ["production"] : [];
}

export type StoreCopyRequest = (
  | { mode: "preview"; destination: StoreCopyDestination; name: string; options: StoreCopyOptions }
  | { mode: "preview"; destination?: never }
  | { mode: "status"; requestId: string; origin?: "pilot" | "sandbox" }
  | { mode: "apply"; requestId: string; name: string; revision: string; options: StoreCopyOptions }) & { destination?: StoreCopyDestination };

export type StoreCopyResult =
  | { status: "preview"; revision: string; products: number; promotions: number }
  | { status: "absent" }
  | { status: "created"; storeId: string; name: string };
