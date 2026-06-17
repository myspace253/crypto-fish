import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchCloudProfile, saveCloudProfile, isSupabaseConfigured } from "@/lib/game/cloudSync";

const KEY = "fishchain-state-v3";

export type TxStatus = "pending" | "mined" | "confirmed" | "failed";

export type TxRecord = {
  hash: string;
  kind: "rod" | "bait";
  itemId: string;
  itemName: string;
  priceEth: number;
  status: TxStatus;
  confirmations: number;
  required: number;
  blockNumber?: number;
  credited: boolean;
  createdAt: number;
  updatedAt: number;
  error?: string;
};

export type Profile = {
  points: number;
  ownedRods: string[];
  activeRod: string;
  baits: Record<string, number>;
  activeBait: string | null;
  caught: { fishId: string; points: number; at: number }[];
  totalCatches: number;
  transactions: TxRecord[];
  // Idempotency: tx hashes that have already credited inventory.
  processedTxs: Record<string, true>;
  // Timestamp (ms) of the last successful daily free bait claim.
  lastFreeBaitClaim: number | null;
};

export type GameState = {
  wallet: string | null;
  profiles: Record<string, Profile>; // keyed by lowercased address
  // Global tally of rod mints across ALL wallets on this device — enforces
  // the client-side supply cap when no contract is deployed yet.
  rodMints: Record<string, number>;
};

export type CloudSyncStatus = "disabled" | "idle" | "loading" | "synced" | "error";

const emptyProfile = (): Profile => ({
  points: 0,
  ownedRods: ["bamboo"],
  activeRod: "bamboo",
  baits: { worm: 3 },
  activeBait: "worm",
  caught: [],
  totalCatches: 0,
  transactions: [],
  processedTxs: {},
  lastFreeBaitClaim: null,
});

const initial: GameState = {
  wallet: null,
  profiles: {},
  rodMints: {},
};

export function useGameState() {
  const [state, setState] = useState<GameState>(initial);
  const [loaded, setLoaded] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(
    isSupabaseConfigured ? "idle" : "disabled"
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        setState({ ...initial, ...parsed });
      }
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify(state));
  }, [state, loaded]);

  const walletKey = state.wallet?.toLowerCase() ?? null;

  useEffect(() => {
    if (!walletKey) return;
    setState((s) =>
      s.profiles[walletKey]
        ? s
        : { ...s, profiles: { ...s.profiles, [walletKey]: emptyProfile() } }
    );
  }, [walletKey]);

  // ── Cloud sync: pull on wallet connect ────────────────────────────────────
  // When a wallet connects (and Supabase is configured), fetch its saved
  // profile from the cloud and merge it with whatever's on this device, so
  // points/items earned on another device or browser aren't lost. The merge
  // keeps the side with more points (a simple "further along wins" heuristic)
  // while unioning owned rods, baits, and catch history so nothing earned on
  // either side disappears.
  const cloudSyncedWalletRef = useRef<string | null>(null);

  useEffect(() => {
    if (!walletKey || !isSupabaseConfigured || !loaded) return;
    if (cloudSyncedWalletRef.current === walletKey) return;
    cloudSyncedWalletRef.current = walletKey;

    setCloudStatus("loading");
    fetchCloudProfile(walletKey)
      .then((cloud) => {
        if (!cloud) {
          setCloudStatus("synced");
          return;
        }
        setState((s) => {
          const local = s.profiles[walletKey] ?? emptyProfile();
          const merged = mergeProfiles(local, cloud);
          return { ...s, profiles: { ...s.profiles, [walletKey]: merged } };
        });
        setCloudStatus("synced");
      })
      .catch((err) => {
        console.error("[supabase] profile sync failed:", err);
        setCloudStatus("error");
      });
  }, [walletKey, loaded]);

  // ── Cloud sync: push on profile change (debounced) ────────────────────────
  // Saves the merged-in cloud fetch too, but only after it has completed —
  // otherwise a quick save right after connect could overwrite cloud data
  // with the pre-merge local state.
  const profileForSync = walletKey ? state.profiles[walletKey] : null;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!walletKey || !isSupabaseConfigured || !profileForSync) return;
    if (cloudSyncedWalletRef.current !== walletKey) return; // wait for initial pull

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveCloudProfile(walletKey, profileForSync).catch((err) => {
        console.error("[supabase] profile save failed:", err);
        setCloudStatus("error");
      });
    }, 1200);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [walletKey, profileForSync]);

  const profile: Profile = useMemo(() => {
    const p = (walletKey && state.profiles[walletKey]) || emptyProfile();
    // Backfill fields added in later versions for profiles saved before they existed.
    return p.lastFreeBaitClaim === undefined ? { ...p, lastFreeBaitClaim: null } : p;
  }, [walletKey, state.profiles]);

  const setWallet = useCallback((addr: string | null) => {
    cloudSyncedWalletRef.current = null;
    setCloudStatus(isSupabaseConfigured ? "idle" : "disabled");
    setState((s) => ({ ...s, wallet: addr }));
  }, []);

  const updateProfile = useCallback(
    (fn: (p: Profile) => Profile) => {
      setState((s) => {
        if (!walletKey) return s;
        const current = s.profiles[walletKey] ?? emptyProfile();
        return {
          ...s,
          profiles: { ...s.profiles, [walletKey]: fn(current) },
        };
      });
    },
    [walletKey]
  );

  const incrementRodMint = useCallback((rodId: string) => {
    setState((s) => ({
      ...s,
      rodMints: { ...s.rodMints, [rodId]: (s.rodMints[rodId] ?? 0) + 1 },
    }));
  }, []);

  return {
    state,
    profile,
    setWallet,
    updateProfile,
    incrementRodMint,
    rodMints: state.rodMints,
    loaded,
    cloudStatus,
  };
}

/**
 * Merge a local (on-device) profile with one fetched from Supabase, so
 * that progress made on either side is preserved when a wallet logs in
 * on a new device/browser. Strategy:
 *   - Scalar "progress" fields (points, totalCatches) take the larger value.
 *   - Sets (ownedRods, processedTxs) are unioned.
 *   - Bait counts take the larger of the two per bait id.
 *   - Lists (caught, transactions) are merged and de-duplicated, newest first.
 *   - "Most recent wins" fields (activeRod, activeBait, lastFreeBaitClaim)
 *     use whichever side has the more recent activity, falling back to cloud.
 */
function mergeProfiles(local: Profile, cloud: Profile): Profile {
  const ownedRods = Array.from(new Set([...cloud.ownedRods, ...local.ownedRods]));

  const baits: Record<string, number> = { ...cloud.baits };
  for (const [id, count] of Object.entries(local.baits)) {
    baits[id] = Math.max(baits[id] ?? 0, count);
  }

  const processedTxs = { ...cloud.processedTxs, ...local.processedTxs };

  const caught = dedupeByAt([...cloud.caught, ...local.caught])
    .sort((a, b) => b.at - a.at)
    .slice(0, 50);

  const transactions = dedupeByHash([...cloud.transactions, ...local.transactions])
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 100);

  const useLocalAsPrimary = local.points > cloud.points || local.totalCatches > cloud.totalCatches;
  const primary = useLocalAsPrimary ? local : cloud;

  return {
    points: Math.max(local.points, cloud.points),
    totalCatches: Math.max(local.totalCatches, cloud.totalCatches),
    ownedRods,
    activeRod: ownedRods.includes(primary.activeRod) ? primary.activeRod : ownedRods[0] ?? "bamboo",
    baits,
    activeBait: primary.activeBait,
    caught,
    transactions,
    processedTxs,
    lastFreeBaitClaim: Math.max(local.lastFreeBaitClaim ?? 0, cloud.lastFreeBaitClaim ?? 0) || null,
  };
}

function dedupeByAt<T extends { at: number; fishId: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = `${item.fishId}:${item.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function dedupeByHash<T extends { hash: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.hash)) continue;
    seen.add(item.hash);
    out.push(item);
  }
  return out;
}
