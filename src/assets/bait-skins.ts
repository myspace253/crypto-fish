/**
 * Bait Skin Assets — Imported from local PNG files
 */

import wormPack from "./worm-pack.png";
import shrimpPack from "./shrimp-pack.png";
import squidPack from "./squid-pack.png";
import goldenLure from "./golden-lure.png";

export const BAIT_ASSET_URLS: Record<string, string> = {
  worm: wormPack,
  shrimp: shrimpPack,
  squid: squidPack,
  golden: goldenLure,
};

/**
 * Get bait asset URL
 */
export function getBaitAssetUrl(baitId: string): string {
  return BAIT_ASSET_URLS[baitId] || wormPack;
}
