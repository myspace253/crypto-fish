import { useState } from "react";
import { toast } from "sonner";
import { BAITS, RODS, FINALITY_CONFIRMATIONS, SHOP_TOKEN_IDS } from "@/lib/game/data";
import { getRodAssetUrl } from "@/assets/rod-skins";
import { getBaitAssetUrl } from "@/assets/bait-skins";
import {
  sendPayment,
  waitForFinality,
  ensureBaseMainnet,
  getPaymentTarget,
  isShopContractConfigured,
  BASESCAN_TX,
} from "@/lib/game/payments";
import type { TxRecord, TxStatus } from "@/lib/game/state";

type RecordTx = (tx: TxRecord) => void;
type UpdateTx = (hash: string, patch: Partial<TxRecord>) => void;
type IsProcessed = (hash: string) => boolean;

export function Shop({
  ownedRods,
  baits,
  rodMints,
  onPurchasedRod,
  onPurchasedBait,
  onSelectRod,
  onSelectBait,
  activeRod,
  activeBait,
  wallet,
  recordTx,
  updateTx,
  isProcessed,
}: {
  ownedRods: string[];
  baits: Record<string, number>;
  rodMints: Record<string, number>;
  onPurchasedRod: (id: string) => void;
  onPurchasedBait: (id: string) => void;
  onSelectRod: (id: string) => void;
  onSelectBait: (id: string) => void;
  activeRod: string;
  activeBait: string | null;
  wallet: string | null;
  recordTx: RecordTx;
  updateTx: UpdateTx;
  isProcessed: IsProcessed;
}) {
  const [pending, setPending] = useState<string | null>(null);

  async function buy(
    kind: "rod" | "bait",
    id: string,
    price: number,
    itemName: string
  ) {
    if (!wallet) {
      toast.error("Connect your wallet first.");
      return;
    }
    if (price <= 0) {
      if (kind === "rod") onPurchasedRod(id);
      else onPurchasedBait(id);
      return;
    }
    // Enforce supply cap before sending tx.
    if (kind === "rod") {
      const rod = RODS.find((r) => r.id === id)!;
      if (rod.supplyCap !== undefined) {
        const minted = rodMints[id] ?? 0;
        if (minted >= rod.supplyCap) {
          toast.error("Sold out", {
            description: `${rod.name} reached its hard cap of ${rod.supplyCap}.`,
          });
          return;
        }
      }
    }

    const key = `${kind}:${id}`;
    setPending(key);
    const tId = toast.loading("Switching to Base mainnet…");
    let txHash: string | null = null;

    try {
      await ensureBaseMainnet();
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const target = getPaymentTarget(kind, id, nonce, SHOP_TOKEN_IDS[id]);

      toast.loading(`Sending ${price} ETH on Base…`, { id: tId });
      txHash = await sendPayment(wallet, price, target);

      // Idempotency guard — must not credit the same hash twice.
      if (isProcessed(txHash)) {
        toast.warning("This transaction was already credited.", { id: tId });
        return;
      }

      recordTx({
        hash: txHash,
        kind,
        itemId: id,
        itemName,
        priceEth: price,
        status: "pending",
        confirmations: 0,
        required: FINALITY_CONFIRMATIONS,
        credited: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      toast.loading(`Tx sent. Waiting ${FINALITY_CONFIRMATIONS} confirmations…`, {
        id: tId,
        description: shortTx(txHash),
      });

      const hash = txHash;
      const ok = await waitForFinality(hash, FINALITY_CONFIRMATIONS, (p) => {
        const status: TxStatus =
          p.status === "confirmed"
            ? "confirmed"
            : p.status === "failed"
            ? "failed"
            : p.status === "mined"
            ? "mined"
            : "pending";
        updateTx(hash, {
          status,
          confirmations: p.confirmations,
          required: p.required,
          blockNumber: p.blockNumber,
          updatedAt: Date.now(),
        });
      });

      if (!ok) {
        updateTx(hash, { status: "failed", updatedAt: Date.now() });
        throw new Error("Transaction reverted on-chain.");
      }

      // Double-check idempotency after the long wait.
      if (isProcessed(hash)) {
        toast.info("Already credited.", { id: tId });
        return;
      }

      if (kind === "rod") onPurchasedRod(id);
      else onPurchasedBait(id);

      updateTx(hash, { status: "confirmed", credited: true, updatedAt: Date.now() });

      toast.success("Payment finalized!", {
        id: tId,
        description: `${FINALITY_CONFIRMATIONS}+ confirmations on Base`,
        action: {
          label: "BaseScan",
          onClick: () => window.open(BASESCAN_TX(hash), "_blank"),
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Payment failed";
      if (txHash) {
        updateTx(txHash, { status: "failed", error: msg, updatedAt: Date.now() });
      }
      toast.error("Payment failed", { id: tId, description: msg });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl">Fishing Rods</h2>
          <span className="text-xs text-muted-foreground">Base · Native ETH</span>
        </div>
        <div className="grid gap-3">
          {RODS.map((r) => {
            const owned = ownedRods.includes(r.id);
            const active = activeRod === r.id;
            const isPending = pending === `rod:${r.id}`;
            const minted = rodMints[r.id] ?? 0;
            const soldOut = r.supplyCap !== undefined && minted >= r.supplyCap;
            return (
              <div
                key={r.id}
                className={`rounded-xl border bg-card/60 p-4 backdrop-blur transition ${
                  active ? "border-primary shadow-lg shadow-primary/20" : "border-border"
                }`}
              >
                <div className="flex items-center gap-3">
                  <img
                    src={getRodAssetUrl(r.id)}
                    alt={r.name}
                    className="h-12 w-12 flex-shrink-0 object-contain"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold">{r.name}</h3>
                      {active && (
                        <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-bold text-primary">
                          EQUIPPED
                        </span>
                      )}
                      {owned && !active && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                          OWNED
                        </span>
                      )}
                      {r.supplyCap !== undefined && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            soldOut
                              ? "bg-destructive/20 text-destructive"
                              : "bg-gold/20 text-gold"
                          }`}
                        >
                          {soldOut ? "SOLD OUT" : `${minted}/${r.supplyCap} minted`}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
                      <span>Rate {Math.round(r.catchRate * 100)}%</span>
                      <span>Rare ×{r.rareBoost}</span>
                      <span>{r.speed}s</span>
                    </div>
                  </div>
                  {owned ? (
                    <button
                      onClick={() => onSelectRod(r.id)}
                      disabled={active}
                      className="rounded-full border border-border px-4 py-2 text-xs font-semibold disabled:opacity-40"
                    >
                      {active ? "Active" : "Equip"}
                    </button>
                  ) : (
                    <button
                      onClick={() => buy("rod", r.id, r.price, r.name)}
                      disabled={!wallet || isPending || !!pending || soldOut}
                      className="rounded-full bg-gradient-to-r from-primary to-gold px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-40"
                    >
                      {soldOut
                        ? "Sold out"
                        : isPending
                        ? "Paying…"
                        : r.price === 0
                        ? "Free"
                        : `Ξ ${r.price}`}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl">Baits & Lures</h2>
          <span className="text-xs text-muted-foreground">Pack of 10</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {BAITS.map((b) => {
            const count = baits[b.id] ?? 0;
            const active = activeBait === b.id;
            const isPending = pending === `bait:${b.id}`;
            return (
              <div
                key={b.id}
                className={`rounded-xl border bg-card/60 p-3 backdrop-blur transition ${
                  active ? "border-accent shadow-lg shadow-accent/20" : "border-border"
                }`}
              >
                <div className="flex items-center gap-2">
                  <img
                    src={getBaitAssetUrl(b.id)}
                    alt={b.name}
                    className="h-10 w-10 flex-shrink-0 object-contain"
                  />
                  <div className="flex-1">
                    <div className="text-sm font-bold">{b.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      +{Math.round(b.bonus * 100)}% · bias {b.rarityBias}
                    </div>
                  </div>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-mono">
                    ×{count}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() => onSelectBait(b.id)}
                    disabled={count <= 0 || active}
                    className="flex-1 rounded-md border border-border py-1.5 text-xs font-semibold disabled:opacity-40"
                  >
                    {active ? "Selected" : "Use"}
                  </button>
                  <button
                    onClick={() => buy("bait", b.id, b.price, b.name)}
                    disabled={!wallet || isPending || !!pending}
                    className="flex-1 rounded-md bg-accent py-1.5 text-xs font-bold text-accent-foreground disabled:opacity-40"
                  >
                    {isPending ? "Paying…" : `Buy Ξ${b.price}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <p className="text-[10px] text-muted-foreground">
        {isShopContractConfigured
          ? <>Rod & bait purchases call the FishChainShop contract on Base mainnet, minting an on-chain ERC-1155 item to your wallet.</>
          : <>Payments are sent as native ETH on Base mainnet to the treasury wallet.</>}{" "}
        Items unlock only after {FINALITY_CONFIRMATIONS}+ confirmations (reorg
        safe). Each transaction hash can credit your inventory exactly once.
      </p>
    </div>
  );
}

function shortTx(hash: string) {
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`;
}
