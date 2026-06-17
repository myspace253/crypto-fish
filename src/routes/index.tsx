import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";
import { WalletConnect } from "@/components/game/WalletConnect";
import { FishingArea } from "@/components/game/FishingArea";
import { Shop } from "@/components/game/Shop";
import { TxHistory } from "@/components/game/TxHistory";
import { useGameState, type CloudSyncStatus } from "@/lib/game/state";
import type { TxRecord } from "@/lib/game/state";
import {
  FISHES,
  POINTS_PER_TOKEN,
  RARITY_COLORS,
  DAILY_FREE_BAIT_ID,
  DAILY_FREE_BAIT_AMOUNT,
  DAILY_FREE_BAIT_COOLDOWN_MS,
  BAITS,
  type Bait,
  type FishLocation,
} from "@/lib/game/data";
import { getBaitAssetUrl } from "@/assets/bait-skins";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FishChain — Web3 Fishing on Base" },
      { name: "description", content: "Onchain fishing on Base mainnet. Pay for rods & bait with native ETH, earn points, convert to $FISH at TGE." },
      { property: "og:title", content: "FishChain — Web3 Fishing" },
      { property: "og:description", content: "Real fishing game on Base. Native ETH payments, sea & lake, rare fish, token rewards." },
    ],
  }),
  component: Index,
});

function Index() {
  const { state, profile, setWallet, updateProfile, incrementRodMint, rodMints, loaded, cloudStatus } = useGameState();
  const [location, setLocation] = useState<FishLocation>("lake");
  const [tab, setTab] = useState<"shop" | "log" | "tx">("shop");

  const baitCount = profile.activeBait ? profile.baits[profile.activeBait] ?? 0 : 0;

  const isProcessed = useCallback(
    (hash: string) => !!profile.processedTxs[hash.toLowerCase()],
    [profile.processedTxs]
  );

  const recordTx = useCallback(
    (tx: TxRecord) =>
      updateProfile((p) => ({
        ...p,
        transactions: [tx, ...p.transactions].slice(0, 100),
      })),
    [updateProfile]
  );

  const updateTx = useCallback(
    (hash: string, patch: Partial<TxRecord>) =>
      updateProfile((p) => ({
        ...p,
        transactions: p.transactions.map((t) =>
          t.hash === hash ? { ...t, ...patch } : t
        ),
      })),
    [updateProfile]
  );

  const catchCounts = useMemo(() => {
    const m = new Map<string, number>();
    profile.caught.forEach((c) => m.set(c.fishId, (m.get(c.fishId) ?? 0) + 1));
    return m;
  }, [profile.caught]);

  // ── Daily Free Bait — one free Worm x10 claim every 24 hours ──────────────
  const freeBait = BAITS.find((b) => b.id === DAILY_FREE_BAIT_ID)!;
  const msSinceClaim = profile.lastFreeBaitClaim
    ? Date.now() - profile.lastFreeBaitClaim
    : Infinity;
  const canClaimFreeBait = !state.wallet ? false : msSinceClaim >= DAILY_FREE_BAIT_COOLDOWN_MS;
  const freeBaitCooldownMs = Math.max(0, DAILY_FREE_BAIT_COOLDOWN_MS - msSinceClaim);

  const claimFreeBait = useCallback(() => {
    if (!state.wallet) return;
    const now = Date.now();
    const since = profile.lastFreeBaitClaim ? now - profile.lastFreeBaitClaim : Infinity;
    if (since < DAILY_FREE_BAIT_COOLDOWN_MS) return;
    updateProfile((p) => ({
      ...p,
      baits: {
        ...p.baits,
        [DAILY_FREE_BAIT_ID]: (p.baits[DAILY_FREE_BAIT_ID] ?? 0) + DAILY_FREE_BAIT_AMOUNT,
      },
      activeBait: p.activeBait ?? DAILY_FREE_BAIT_ID,
      lastFreeBaitClaim: now,
    }));
  }, [state.wallet, profile.lastFreeBaitClaim, updateProfile]);

  if (!loaded) return null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-secondary/30">
      <Toaster position="top-center" richColors />
      <header className="sticky top-0 z-40 border-b border-border bg-background/70 backdrop-blur-lg">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="text-3xl"></div>
            <div>
              <h1 className="text-xl tracking-wider">FishChain</h1>
              <p className="text-[10px] uppercase text-muted-foreground">Base Mainnet · Native ETH</p>
            </div>
          </div>

          <div className="hidden items-center gap-4 md:flex">
            <Stat label="Points" value={profile.points.toLocaleString()} accent />
            <Stat label="$FISH (TGE)" value={(profile.points / POINTS_PER_TOKEN).toFixed(2)} />
            <Stat label="Catches" value={profile.totalCatches.toString()} />
          </div>

          <div className="flex items-center gap-2">
            <CloudSyncBadge status={cloudStatus} wallet={state.wallet} />
            <WalletConnect
              wallet={state.wallet}
              onConnect={(addr) => setWallet(addr)}
              onDisconnect={() => setWallet(null)}
            />
          </div>
        </div>
        <div className="flex gap-3 px-4 pb-2 md:hidden">
          <Stat label="Pts" value={profile.points.toLocaleString()} accent />
          <Stat label="$FISH" value={(profile.points / POINTS_PER_TOKEN).toFixed(2)} />
          <Stat label="Catches" value={profile.totalCatches.toString()} />
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <div className="flex gap-2 rounded-full border border-border bg-card/60 p-1 backdrop-blur">
            {(["lake", "sea"] as FishLocation[]).map((loc) => (
              <button
                key={loc}
                onClick={() => setLocation(loc)}
                className={`flex-1 rounded-full px-4 py-2 text-sm font-bold transition ${
                  location === loc
                    ? "bg-gradient-to-r from-primary to-gold text-primary-foreground shadow-lg"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {loc === "lake" ? "🏞️ Lake" : "🌊 Sea"}
              </button>
            ))}
          </div>

          <FishingArea
            location={location}
            activeRodId={profile.activeRod}
            activeBaitId={profile.activeBait}
            baitCount={baitCount}
            wallet={state.wallet}
            onUseBait={() =>
              updateProfile((p) =>
                p.activeBait
                  ? { ...p, baits: { ...p.baits, [p.activeBait]: Math.max(0, (p.baits[p.activeBait] ?? 0) - 1) } }
                  : p
              )
            }
            onCatch={(fish) =>
              updateProfile((p) => ({
                ...p,
                points: p.points + fish.points,
                totalCatches: p.totalCatches + 1,
                caught: [{ fishId: fish.id, points: fish.points, at: Date.now() }, ...p.caught].slice(0, 50),
              }))
            }
          />

          <DailyFreeBait
            freeBait={freeBait}
            canClaim={canClaimFreeBait}
            cooldownMs={freeBaitCooldownMs}
            wallet={state.wallet}
            onClaim={claimFreeBait}
          />


          <div className="grid grid-cols-3 gap-3">
            <BigStat label="Total Catches" value={profile.totalCatches} />
            <BigStat label="Unique Species" value={catchCounts.size} />
            <BigStat
              label="Best Catch"
              value={profile.caught.length ? Math.max(...profile.caught.map((c) => c.points)) : 0}
              suffix="pts"
            />
          </div>
        </div>

        <aside className="space-y-3">
          <div className="flex gap-1 rounded-full border border-border bg-card/60 p-1">
            {([
              { id: "shop", label: "🛒 Shop" },
              { id: "log", label: "📔 Log" },
              { id: "tx", label: "⛓️ Tx" },
            ] as const).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex-1 rounded-full py-2 text-xs font-bold transition ${
                  tab === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "shop" ? (
            <Shop
              ownedRods={profile.ownedRods}
              baits={profile.baits}
              rodMints={rodMints}
              activeRod={profile.activeRod}
              activeBait={profile.activeBait}
              wallet={state.wallet}
              recordTx={recordTx}
              updateTx={updateTx}
              isProcessed={isProcessed}
              onSelectRod={(id) => updateProfile((p) => ({ ...p, activeRod: id }))}
              onSelectBait={(id) => updateProfile((p) => ({ ...p, activeBait: id }))}
              onPurchasedRod={(id) => {
                // Idempotent crediting at the profile level — also bumps the
                // global supply tally so caps are enforced across wallets.
                let credited = false;
                updateProfile((p) => {
                  if (p.ownedRods.includes(id)) return { ...p, activeRod: id };
                  credited = true;
                  return { ...p, ownedRods: [...p.ownedRods, id], activeRod: id };
                });
                if (credited) incrementRodMint(id);
              }}
              onPurchasedBait={(id) =>
                updateProfile((p) => ({
                  ...p,
                  baits: { ...p.baits, [id]: (p.baits[id] ?? 0) + 10 },
                  activeBait: p.activeBait ?? id,
                }))
              }
            />
          ) : tab === "log" ? (
            <CatchLog catchCounts={catchCounts} recent={profile.caught} />
          ) : (
            <TxHistory transactions={profile.transactions} />
          )}
        </aside>
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        <p>FishChain · Payments on Base mainnet to <span className="font-mono">0x2233…BaB6</span></p>
        <p className="mt-1">Items are bound to your wallet and persist permanently after on-chain confirmation.</p>
      </footer>
    </div>
  );
}

function CloudSyncBadge({ status, wallet }: { status: CloudSyncStatus; wallet: string | null }) {
  if (status === "disabled" || !wallet) return null;

  const config: Record<Exclude<CloudSyncStatus, "disabled">, { label: string; cls: string }> = {
    idle:    { label: "Cloud",     cls: "text-muted-foreground border-border" },
    loading: { label: "Syncing…",  cls: "text-muted-foreground border-border animate-pulse" },
    synced:  { label: "Synced",    cls: "text-emerald-400 border-emerald-500/30" },
    error:   { label: "Sync error", cls: "text-destructive border-destructive/30" },
  };
  const c = config[status];

  return (
    <span
      title="Your points and items are saved to your wallet and restored on any device."
      className={`hidden items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wider sm:flex ${c.cls}`}
    >
      ☁️ {c.label}
    </span>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-card/60 px-3 py-1.5 backdrop-blur">
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`font-mono text-sm font-bold ${accent ? "text-gold" : "text-foreground"}`}>{value}</div>
    </div>
  );
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function DailyFreeBait({
  freeBait,
  canClaim,
  cooldownMs,
  wallet,
  onClaim,
}: {
  freeBait: Bait;
  canClaim: boolean;
  cooldownMs: number;
  wallet: string | null;
  onClaim: () => void;
}) {
  // Live countdown — ticks every second while a cooldown is active.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (canClaim) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [canClaim]);

  return (
    <div className="rounded-2xl border border-border bg-gradient-to-br from-card via-card to-secondary/50 p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src={getBaitAssetUrl(freeBait.id)}
            alt={freeBait.name}
            className="h-12 w-12 flex-shrink-0 object-contain"
          />
          <div>
            <h3 className="text-lg">Daily Free Bait</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Claim <span className="font-mono text-foreground">{DAILY_FREE_BAIT_AMOUNT}× {freeBait.name.split(" ")[0]}</span> for free, once every 24 hours.
            </p>
          </div>
        </div>
        <button
          onClick={onClaim}
          disabled={!wallet || !canClaim}
          className="whitespace-nowrap rounded-full bg-gradient-to-r from-primary to-gold px-4 py-2 text-xs font-bold text-primary-foreground transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {!wallet ? "Connect Wallet" : canClaim ? "Claim Free Bait" : formatCountdown(cooldownMs)}
        </button>
      </div>
    </div>
  );
}

function BigStat({ label, value, suffix }: { label: string; value: number; suffix?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card/60 p-3 text-center backdrop-blur">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-black text-foreground">
        {value} {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

function CatchLog({
  catchCounts,
  recent,
}: {
  catchCounts: Map<string, number>;
  recent: { fishId: string; points: number; at: number }[];
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card/60 p-4 backdrop-blur">
        <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-muted-foreground">Species Codex</h3>
        <div className="grid grid-cols-2 gap-2">
          {FISHES.map((f) => {
            const count = catchCounts.get(f.id) ?? 0;
            const found = count > 0;
            return (
              <div
                key={f.id}
                className={`rounded-lg border border-border p-2 ${found ? "bg-secondary/40" : "bg-muted/30 opacity-60"}`}
              >
                <div className="flex items-center gap-2">
                  <div className="text-2xl">{found ? f.emoji : "❓"}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold">{found ? f.name : "???"}</div>
                    <div className={`text-[10px] ${RARITY_COLORS[f.rarity]}`}>{f.rarity}</div>
                  </div>
                  <div className="text-[10px] font-mono text-muted-foreground">×{count}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/60 p-4 backdrop-blur">
        <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-muted-foreground">Recent Catches</h3>
        {recent.length === 0 ? (
          <p className="text-xs text-muted-foreground">No catches yet. Cast your line!</p>
        ) : (
          <ul className="space-y-1">
            {recent.slice(0, 8).map((c, i) => {
              const fish = FISHES.find((f) => f.id === c.fishId);
              if (!fish) return null;
              return (
                <li key={i} className="flex items-center justify-between rounded-md px-2 py-1 text-xs hover:bg-muted/50">
                  <span className="flex items-center gap-2">
                    <span>{fish.emoji}</span>
                    <span className="font-semibold">{fish.name}</span>
                  </span>
                  <span className="font-mono font-bold text-gold">+{c.points}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
