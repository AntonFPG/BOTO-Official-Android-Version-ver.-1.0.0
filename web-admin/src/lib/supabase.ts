import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

export const isSupabaseConfigured =
  supabaseUrl.startsWith("https://") &&
  !supabaseUrl.includes("YOUR_PROJECT_REF") &&
  supabaseAnonKey.length > 0 &&
  !supabaseAnonKey.includes("YOUR_SUPABASE");

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export async function logAdminEvent(
  electionId: string | null,
  eventType: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!supabase) return;
  await supabase.rpc("admin_log_event", {
    p_election_id: electionId,
    p_event_type: eventType,
    p_details: details,
  });
}
