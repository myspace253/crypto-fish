import { useState } from "react";

type EthereumProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export function WalletConnect({
  wallet,
  onConnect,
  onDisconnect,
}: {
  wallet: string | null;
  onConnect: (addr: string) => void;
  onDisconnect: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    setError(null);
    setLoading(true);
    try {
      if (typeof window !== "undefined" && window.ethereum) {
        const accounts = (await window.ethereum.request({
          method: "eth_requestAccounts",
        })) as string[];
        if (accounts?.[0]) onConnect(accounts[0]);
      } else {
        // Mock wallet for demo (no MetaMask installed)
        const mock =
          "0x" +
          Array.from({ length: 40 }, () =>
            Math.floor(Math.random() * 16).toString(16)
          ).join("");
        await new Promise((r) => setTimeout(r, 600));
        onConnect(mock);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed");
    } finally {
      setLoading(false);
    }
  };

  if (wallet) {
    return (
      <button
        onClick={onDisconnect}
        className="flex items-center gap-2 rounded-full border border-border bg-card/80 px-4 py-2 text-sm font-medium backdrop-blur transition hover:border-primary"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
        <span className="font-mono text-foreground">
          {wallet.slice(0, 6)}…{wallet.slice(-4)}
        </span>
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={connect}
        disabled={loading}
        className="rounded-full bg-gradient-to-r from-primary to-gold px-5 py-2 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/30 transition hover:scale-105 disabled:opacity-60"
      >
        {loading ? "Connecting…" : "Connect Wallet"}
      </button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
