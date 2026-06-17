/**
 * Canonical catalog of FishChain on-chain items.
 *
 * Single source of truth — used by:
 *   - generate-metadata.ts  → builds per-token JSON + collection JSON
 *   - upload-ipfs.ts        → pins art + JSON to IPFS via Pinata
 *   - apply-onchain.ts      → calls setItem / setItemImage / setContractURI
 *   - validate-opensea.ts   → fetches tokenURI(id) and asserts OpenSea schema
 *
 * Keep the IDs in sync with the Solidity constants in
 * `contracts/FishChainShop.sol`.
 */

export type ItemKind = "Rod" | "Bait";
export type Rarity =
  | "Common"
  | "Uncommon"
  | "Rare"
  | "Epic"
  | "Legendary"
  | "Mythic";

export interface CatalogItem {
  id: number;
  slug: string;
  artFile: string; // path under scripts/metadata/art/
  name: string;
  description: string;
  category: ItemKind;
  rarity: Rarity;
  priceWei: bigint;
  cap: number; // 0 = uncapped
  amountPerBuy: number;
  enabled: boolean;
}

export const CATALOG: CatalogItem[] = [
  {
    id: 1,
    slug: "carbon",
    artFile: "carbon.png",
    name: "Carbon Rod",
    description:
      "Lightweight carbon-fibre rod. Faster casts and a higher catch rate. Capped at 5,000 units across FishChain on Base.",
    category: "Rod",
    rarity: "Rare",
    priceWei: 10_000_000_000_000_000n, // 0.01 ETH
    cap: 5000,
    amountPerBuy: 1,
    enabled: true,
  },
  {
    id: 2,
    slug: "titan",
    artFile: "titan.png",
    name: "Titan Pro Rod",
    description:
      "Tournament-grade titanium rod. Pulls in epic catches with ease. Only 100 will ever exist on Base.",
    category: "Rod",
    rarity: "Epic",
    priceWei: 50_000_000_000_000_000n, // 0.05 ETH
    cap: 100,
    amountPerBuy: 1,
    enabled: true,
  },
  {
    id: 3,
    slug: "mythic",
    artFile: "mythic.png",
    name: "Mythic Trident",
    description:
      "Forged by the deep. The ultimate FishChain rod. Hard-capped at 50 across all of Base mainnet.",
    category: "Rod",
    rarity: "Mythic",
    priceWei: 200_000_000_000_000_000n, // 0.2 ETH
    cap: 50,
    amountPerBuy: 1,
    enabled: true,
  },
  {
    id: 100,
    slug: "worm",
    artFile: "worm.png",
    name: "Worm Pack",
    description: "Classic worms. A reliable starter bait. Pack of 10.",
    category: "Bait",
    rarity: "Common",
    priceWei: 1_000_000_000_000_000n, // 0.001 ETH
    cap: 0,
    amountPerBuy: 10,
    enabled: true,
  },
  {
    id: 101,
    slug: "shrimp",
    artFile: "shrimp.png",
    name: "Shrimp Pack",
    description: "Fresh shrimp — irresistible to mid-tier fish. Pack of 10.",
    category: "Bait",
    rarity: "Uncommon",
    priceWei: 5_000_000_000_000_000n,
    cap: 0,
    amountPerBuy: 10,
    enabled: true,
  },
  {
    id: 102,
    slug: "squid",
    artFile: "squid.png",
    name: "Squid Pack",
    description: "Deep-sea squid bait. Lures rare oceanic catches. Pack of 10.",
    category: "Bait",
    rarity: "Rare",
    priceWei: 15_000_000_000_000_000n,
    cap: 0,
    amountPerBuy: 10,
    enabled: true,
  },
  {
    id: 103,
    slug: "golden",
    artFile: "golden.png",
    name: "Golden Lure",
    description:
      "Hand-crafted golden lure. Dramatically boosts legendary spawn rate. Pack of 10.",
    category: "Bait",
    rarity: "Legendary",
    priceWei: 40_000_000_000_000_000n,
    cap: 0,
    amountPerBuy: 10,
    enabled: true,
  },
];

export const COLLECTION = {
  name: "FishChain Gear",
  description:
    "On-chain rods and bait that power FishChain — a Web3 fishing game on Base. Rare rods are hard-capped: 50 Mythic Tridents, 100 Titan Pros, 5,000 Carbon Rods. Bait is consumable.",
  external_link: "https://fishchain.game",
  bannerArtFile: "banner.png",
  logoArtFile: "logo.png",
  seller_fee_basis_points: 500, // 5%
};

/** OpenSea-style metadata object for a single token id. */
export function buildTokenMetadata(item: CatalogItem, imageUri: string) {
  return {
    name: item.name,
    description: item.description,
    image: imageUri,
    external_url: `https://fishchain.game/item/${item.id}`,
    attributes: [
      { trait_type: "Category", value: item.category },
      { trait_type: "Rarity", value: item.rarity },
      {
        trait_type: "Supply Cap",
        value: item.cap === 0 ? "Unlimited" : String(item.cap),
      },
      {
        trait_type: "Pack Size",
        display_type: "number",
        value: item.amountPerBuy,
      },
      {
        trait_type: "Price (wei)",
        display_type: "number",
        value: Number(item.priceWei),
      },
    ],
  };
}

/** OpenSea contract-level metadata: https://docs.opensea.io/docs/contract-level-metadata */
export function buildContractMetadata(opts: {
  imageUri: string;
  bannerUri: string;
  feeRecipient: string;
}) {
  return {
    name: COLLECTION.name,
    description: COLLECTION.description,
    image: opts.imageUri,
    banner_image: opts.bannerUri,
    external_link: COLLECTION.external_link,
    seller_fee_basis_points: COLLECTION.seller_fee_basis_points,
    fee_recipient: opts.feeRecipient,
  };
}
