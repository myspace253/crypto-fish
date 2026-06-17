/**
 * Rod Skin Assets — Imported from local PNG files
 */

import bambooRod from "./Bamboo-rod.png";
import carbonRod from "./carbon-rod.png";
import titanRod from "./titan-rod.png";
import mythicRod from "./mythic-trident.png";

export const ROD_ASSET_URLS: Record<string, string> = {
  bamboo: bambooRod,
  carbon: carbonRod,
  titan: titanRod,
  mythic: mythicRod,
};

/**
 * Get rod asset URL with fallback
 */
export function getRodAssetUrl(rodId: string): string {
  return ROD_ASSET_URLS[rodId] || bambooRod;
}
