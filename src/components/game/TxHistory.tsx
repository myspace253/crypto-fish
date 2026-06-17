import { BASESCAN_TX } from "@/lib/game/payments";
import type { TxRecord } from "@/lib/game/state";

const STATUS_STYLES: Record<TxRecord["status"], string> = {
  pending: "bg-amber-500/20 text-amber-400 border-amber-500/40",
  mined: "bg-sky-500/20 text-sky-400 border-sky-500/40",
  confirmed: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40",
  failed: "bg-destructive/20 text-destructive border-destructive/40",
};

const STATUS_LABEL: Record<TxRecord["status"], string> = {
  pending: "Pending",
  mined: "Mined",
  confirmed: "Confirmed",
  failed: "Failed",
};

export function TxHistory({ transactions }: { transactions: TxRecord[] }) {
  if (transactions.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card/60 p-6 text-center text-xs text-muted-foreground backdrop-blur">
        No purchases yet. Buy a rod or bait to see on-chain receipts here.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card/60 p-4 backdrop-blur">
      <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-muted-foreground">
        On-chain Receipts
      </h3>
      <ul className="space-y-2">
        {transactions.map((tx) => {
          const pct = Math.min(
            100,
            Math.round((tx.confirmations / Math.max(1, tx.required)) * 100)
          );
          return (
            <li
              key={tx.hash}
              className="rounded-lg border border-border bg-background/40 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{tx.itemName}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-mono uppercase">
                      {tx.kind}
                    </span>
                  </div>
                  <a
                    href={BASESCAN_TX(tx.hash)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 block truncate font-mono text-[11px] text-primary hover:underline"
                    title={tx.hash}
                  >
                    {tx.hash}
                  </a>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    Ξ {tx.priceEth} ·{" "}
                    {new Date(tx.createdAt).toLocaleString()}
                    {tx.blockNumber ? ` · block ${tx.blockNumber}` : ""}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLES[tx.status]}`}
                >
                  {STATUS_LABEL[tx.status]}
                </span>
              </div>

              {tx.status !== "failed" && (
                <div className="mt-2">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>
                      {tx.confirmations}/{tx.required} confirmations
                    </span>
                    {tx.credited && (
                      <span className="font-bold text-emerald-400">
                        Credited ✓
                      </span>
                    )}
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full transition-all ${
                        tx.status === "confirmed"
                          ? "bg-emerald-500"
                          : "bg-gradient-to-r from-primary to-gold"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )}

              {tx.status === "failed" && tx.error && (
                <p className="mt-2 text-[10px] text-destructive">{tx.error}</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
