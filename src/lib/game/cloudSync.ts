import { getWalletScopedClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Profile } from "@/lib/game/state";

const TABLE = "profiles";

/**
 * Fetch a wallet's saved profile from Supabase, if cloud sync is
 * configured and a row exists. Returns null when Supabase isn't
 * configured, no row exists yet, or the request fails (caller should
 * fall back to localStorage in that case).
 */
export async function fetchCloudProfile(wallet: string): Promise<Profile | null> {
  const client = getWalletScopedClient(wallet);
  if (!client) return null;

  const { data, error } = await client
    .from(TABLE)
    .select("state")
    .eq("wallet", wallet.toLowerCase())
    .maybeSingle();

  if (error) {
    console.error("[supabase] fetchCloudProfile failed:", error.message);
    return null;
  }
  return (data?.state as Profile | undefined) ?? null;
}

/**
 * Upsert a wallet's profile to Supabase. Silently no-ops (and logs) on
 * failure so a flaky network never blocks gameplay — localStorage remains
 * the source of truth on the device either way.
 */
export async function saveCloudProfile(wallet: string, profile: Profile): Promise<void> {
  const client = getWalletScopedClient(wallet);
  if (!client) return;

  const { error } = await client.from(TABLE).upsert(
    {
      wallet: wallet.toLowerCase(),
      points: profile.points,
      total_catches: profile.totalCatches,
      state: profile,
    },
    { onConflict: "wallet" }
  );

  if (error) {
    console.error("[supabase] saveCloudProfile failed:", error.message);
  }
}

export { isSupabaseConfigured };
