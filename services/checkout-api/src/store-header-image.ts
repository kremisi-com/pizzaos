import { STORE_HEADER_MAX_DIMENSION } from "@pizzaos/domain";
import type { MenuImage } from "./menu-images";
import { optimizeStoreLogo, validStoredLogo } from "./store-logo-image";
export const optimizeStoreHeader = (image: MenuImage) => optimizeStoreLogo(image, STORE_HEADER_MAX_DIMENSION);
export const validStoredHeader = (image: MenuImage) => validStoredLogo(image, STORE_HEADER_MAX_DIMENSION);
