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

export type StoreCopyRequest =
  | { mode: "preview" }
  | { mode: "status"; requestId: string }
  | { mode: "apply"; requestId: string; name: string; revision: string; options: StoreCopyOptions };

export type StoreCopyResult =
  | { status: "preview"; revision: string; products: number; promotions: number }
  | { status: "absent" }
  | { status: "created"; storeId: string; name: string };
