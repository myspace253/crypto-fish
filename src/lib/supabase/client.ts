import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Public, browser-safe Supabase client.
//
// Uses the publishable (anon) key, which is safe to ship to the client —
// Row Level Security policies on the `profiles` table (see
// scripts/supabase/profiles.sql) restrict reads/writes so a wallet can only
// touch its own row.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabase = url && key ? createClient(url, key) : null;

// True when Supabase env vars are configured. When false, the game falls
// back to localStorage-only persistence (see lib/game/state.ts).
export const isSupabaseConfigured = !!supabase;

// Returns a Supabase client scoped to a specific wallet address via the
// `x-wallet-address` header, which the RLS policies on `profiles` check
// against the `wallet` column. Returns null if Supabase isn't configured
// or no wallet is connected.
export function getWalletScopedClient(wallet: string | null): SupabaseClient | null {
  if (!supabase || !wallet) return null;
  return createClient(url as string, key as string, {
    global: {
      headers: { "x-wallet-address": wallet.toLowerCase() },
    },
  });
}

