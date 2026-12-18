export interface StoreCopyOptions {
  menu: boolean;
  photos: boolean;
  promotions: boolean;
  schedule: boolean;
  delivery: boolean;
  branding: boolean;
}

export type StoreCopyRequest =
  | { mode: "preview" }
  | { mode: "status"; requestId: string }
  | { mode: "apply"; requestId: string; name: string; revision: string; options: StoreCopyOptions };

export type StoreCopyResult =
  | { status: "preview"; revision: string; products: number; promotions: number }
  | { status: "absent" }
  | { status: "created"; storeId: string; name: string };
