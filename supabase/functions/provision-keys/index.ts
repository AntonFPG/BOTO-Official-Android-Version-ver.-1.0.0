import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateVoterKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let chars = "";
  for (let i = 0; i < 12; i++) {
    chars += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `BOTO-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, message: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const keyPepper = Deno.env.get("BOTO_KEY_PEPPER") ?? "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user || userData.user.app_metadata?.role !== "admin") {
      return new Response(JSON.stringify({ ok: false, message: "Admin authorization required." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const electionId = typeof body?.election_id === "string" ? body.election_id : "";
    const count = Math.min(Math.max(Number(body?.count ?? 1), 1), 250);
    const labelOrGroup = typeof body?.label_or_group === "string" && body.label_or_group.trim()
      ? body.label_or_group.trim()
      : "General";

    if (!electionId) {
      return new Response(JSON.stringify({ ok: false, message: "election_id is required." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const rows: Array<Record<string, unknown>> = [];
    const issuedKeys: Array<{ plaintext_key: string; qr_payload: string; key_prefix: string; label_or_group: string }> = [];

    for (let i = 0; i < count; i++) {
      const plaintext = generateVoterKey();
      const keyPrefix = plaintext.slice(0, 9);
      const keyHash = await sha256Hex(`${keyPepper}${plaintext}`);
      rows.push({
        election_id: electionId,
        key_prefix: keyPrefix,
        key_hash: keyHash,
        label_or_group: labelOrGroup,
        status: "unused",
      });
      issuedKeys.push({
        plaintext_key: plaintext,
        qr_payload: `BOTO1:${plaintext}`,
        key_prefix: keyPrefix,
        label_or_group: labelOrGroup,
      });
    }

    const { error: insertErr } = await adminClient.from("voter_keys").insert(rows);
    if (insertErr) {
      throw insertErr;
    }

    await adminClient.from("audit_logs").insert({
      election_id: electionId,
      actor_type: "admin",
      actor_id: userData.user.email ?? userData.user.id,
      event_type: "KEYS_PROVISIONED",
      details_json: { count, label_or_group: labelOrGroup },
    });

    return new Response(JSON.stringify({ ok: true, issued_keys: issuedKeys }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, message: err instanceof Error ? err.message : "Failed to provision keys" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
