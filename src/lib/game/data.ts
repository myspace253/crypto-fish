export type Rod = {
  id: string;
  name: string;
  price: number; // ETH
  catchRate: number; // 0..1 success per cast
  rareBoost: number; // multiplier for rarity rolls
  speed: number; // seconds per cast
  icon: string;
  supplyCap?: number; // total units that can ever be sold (undefined = unlimited)
};

export type Bait = {
  id: string;
  name: string;
  price: number; // ETH per pack of 10
  bonus: number; // additive to catch rate
  rarityBias: number; // shifts rarity upward
  icon: string;
};

export type FishLocation = "sea" | "lake";

export type Fish = {
  id: string;
  name: string;
  rarity: "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";
  points: number;
  weight: number; // base spawn weight
  location: FishLocation;
  emoji: string;
};

export const RODS: Rod[] = [
  { id: "bamboo", name: "Bamboo Rod", price: 0, catchRate: 0.55, rareBoost: 1.0, speed: 3.5, icon: "🎋" },
  { id: "carbon", name: "Carbon Rod", price: 0.01, catchRate: 0.7, rareBoost: 1.4, speed: 3.0, icon: "🎣", supplyCap: 5000 },
  { id: "titan", name: "Titan Pro Rod", price: 0.05, catchRate: 0.82, rareBoost: 2.0, speed: 2.5, icon: "⚡", supplyCap: 100 },
  { id: "mythic", name: "Mythic Trident", price: 0.2, catchRate: 0.93, rareBoost: 3.2, speed: 2.0, icon: "🔱", supplyCap: 50 },
];

export const BAITS: Bait[] = [
  { id: "worm", name: "Worm x10", price: 0.001, bonus: 0.05, rarityBias: 0.0, icon: "🪱" },
  { id: "shrimp", name: "Shrimp x10", price: 0.005, bonus: 0.1, rarityBias: 0.15, icon: "🦐" },
  { id: "squid", name: "Squid x10", price: 0.015, bonus: 0.15, rarityBias: 0.35, icon: "🦑" },
  { id: "golden", name: "Golden Lure x10", price: 0.04, bonus: 0.2, rarityBias: 0.6, icon: "✨" },
];

export const FISHES: Fish[] = [
  // Lake
  { id: "minnow", name: "Minnow", rarity: "Common", points: 5, weight: 40, location: "lake", emoji: "🐟" },
  { id: "carp", name: "Carp", rarity: "Common", points: 10, weight: 30, location: "lake", emoji: "🐠" },
  { id: "bass", name: "Bass", rarity: "Uncommon", points: 25, weight: 18, location: "lake", emoji: "🐡" },
  { id: "pike", name: "Pike", rarity: "Rare", points: 60, weight: 8, location: "lake", emoji: "🦈" },
  { id: "goldfish", name: "Golden Koi", rarity: "Epic", points: 150, weight: 3, location: "lake", emoji: "🐉" },
  { id: "lakelegend", name: "Lake Spirit", rarity: "Legendary", points: 500, weight: 1, location: "lake", emoji: "🐲" },
  // Sea
  { id: "sardine", name: "Sardine", rarity: "Common", points: 8, weight: 38, location: "sea", emoji: "🐟" },
  { id: "tuna", name: "Tuna", rarity: "Uncommon", points: 35, weight: 22, location: "sea", emoji: "🐠" },
  { id: "swordfish", name: "Swordfish", rarity: "Rare", points: 90, weight: 10, location: "sea", emoji: "🗡️" },
  { id: "shark", name: "Tiger Shark", rarity: "Epic", points: 220, weight: 4, location: "sea", emoji: "🦈" },
  { id: "kraken", name: "Kraken", rarity: "Legendary", points: 800, weight: 1, location: "sea", emoji: "🐙" },
];

export const RARITY_COLORS: Record<Fish["rarity"], string> = {
  Common: "text-slate-300",
  Uncommon: "text-emerald-400",
  Rare: "text-sky-400",
  Epic: "text-fuchsia-400",
  Legendary: "text-amber-400",
};

export const RARITY_RANK: Record<Fish["rarity"], number> = {
  Common: 0,
  Uncommon: 1,
  Rare: 2,
  Epic: 3,
  Legendary: 4,
};

// ── On-chain catalog mapping ────────────────────────────────────────────────
// Maps a rod/bait id to its token id in the FishChainShop ERC-1155 contract
// (see contracts/FishChainShop.sol — ROD_CARBON=1, ROD_TITAN=2, ROD_MYTHIC=3,
// BAIT_WORM=100, BAIT_SHRIMP=101, BAIT_SQUID=102, BAIT_GOLDEN=103).
// Items with no entry here (e.g. the free Bamboo Rod) are not minted
// on-chain and are credited locally without a contract call.
export const SHOP_TOKEN_IDS: Record<string, bigint> = {
  carbon: 1n,
  titan: 2n,
  mythic: 3n,
  worm: 100n,
  shrimp: 101n,
  squid: 102n,
  golden: 103n,
};

// Conversion: 100 points = 1 $FISH token (mock TGE rate)
export const POINTS_PER_TOKEN = 100;

// Block confirmations on Base required before crediting an item (reorg safety).
export const FINALITY_CONFIRMATIONS = Number(
  (import.meta.env as Record<string, string | undefined>).VITE_FINALITY_CONFIRMATIONS ?? 3
);

// ── Daily Free Bait ───────────────────────────────────────────────────────
// One free claim every 24 hours, grants a Worm x10 pack at no cost.
export const DAILY_FREE_BAIT_ID = "worm";
export const DAILY_FREE_BAIT_AMOUNT = 10;
export const DAILY_FREE_BAIT_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours
