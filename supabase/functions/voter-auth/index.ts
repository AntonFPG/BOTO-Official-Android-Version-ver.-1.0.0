import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function base64UrlEncode(data: Uint8Array): string {
  const bin = Array.from(data, (b) => String.fromCharCode(b)).join("");
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwt(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeVoterKey(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  return trimmed.startsWith("BOTO1:") ? trimmed.slice("BOTO1:".length).trim() : trimmed;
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
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const jwtSecret = Deno.env.get("BOTO_JWT_SECRET") ?? Deno.env.get("SUPABASE_JWT_SECRET") ?? "";
    const keyPepper = Deno.env.get("BOTO_KEY_PEPPER") ?? "";

    if (!jwtSecret) {
      return new Response(
        JSON.stringify({
          ok: false,
          code: "MISSING_JWT_SECRET",
          message: "Set BOTO_JWT_SECRET in Supabase Edge Function Secrets (copy Legacy JWT Secret from Project Settings -> JWT Keys).",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json();
    const rawKey = typeof body?.voter_key === "string" ? body.voter_key : "";
    const normalizedKey = normalizeVoterKey(rawKey);

    if (!normalizedKey || normalizedKey.length < 8) {
      return new Response(
        JSON.stringify({ ok: false, code: "INVALID_FORMAT", message: "Please scan a valid QR pass or enter a full Voter Key." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const keyHash = await sha256Hex(`${keyPepper}${normalizedKey}`);

    const { data: voterKey, error: lookupError } = await adminClient
      .from("voter_keys")
      .select("id, election_id, key_prefix, label_or_group, status, scanned_at, voted_at, receipt_code")
      .eq("key_hash", keyHash)
      .maybeSingle();

    if (lookupError || !voterKey) {
      await adminClient.from("audit_logs").insert({
        election_id: null,
        actor_type: "voter_auth",
        actor_id: normalizedKey.slice(0, 9),
        event_type: "ANOMALY_INVALID_KEY",
        details_json: { source: body?.source ?? "unknown" },
      });
      return new Response(
        JSON.stringify({ ok: false, code: "KEY_NOT_FOUND", message: "Voter key not recognized. Check your pass and try again." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (voterKey.status === "revoked") {
      await adminClient.from("audit_logs").insert({
        election_id: voterKey.election_id,
        actor_type: "voter_auth",
        actor_id: voterKey.key_prefix,
        event_type: "ANOMALY_REVOKED_KEY_SCAN",
        details_json: { source: body?.source ?? "unknown" },
      });
      return new Response(
        JSON.stringify({ ok: false, code: "KEY_REVOKED", message: "This voter key has been revoked by an election administrator." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: election } = await adminClient
      .from("elections")
      .select("id, title, description, status, starts_at, ends_at")
      .eq("id", voterKey.election_id)
      .single();

    if (!election || election.status === "draft") {
      return new Response(
        JSON.stringify({ ok: false, code: "ELECTION_NOT_OPEN", message: "This election has not been opened yet." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    let currentStatus = voterKey.status;
    if (voterKey.status === "unused") {
      await adminClient
        .from("voter_keys")
        .update({ status: "scanned", scanned_at: new Date().toISOString() })
        .eq("id", voterKey.id);
      currentStatus = "scanned";
    }

    await adminClient.from("audit_logs").insert({
      election_id: voterKey.election_id,
      actor_type: "voter_auth",
      actor_id: voterKey.key_prefix,
      event_type: currentStatus === "voted" ? "VOTER_RECEIPT_VIEW" : "VOTER_AUTHENTICATED",
      details_json: { source: body?.source ?? "manual" },
    });

    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        aud: "authenticated",
        role: "authenticated",
        sub: voterKey.id,
        voter_key_id: voterKey.id,
        election_id: voterKey.election_id,
        iat: nowSec,
        exp: nowSec + 60 * 60 * 4, // 4-hour scoped voter session
      },
      jwtSecret,
    );

    return new Response(
      JSON.stringify({
        ok: true,
        access_token: token,
        voter: {
          key_prefix: voterKey.key_prefix,
          label_or_group: voterKey.label_or_group,
          status: currentStatus,
          voted_at: voterKey.voted_at,
          receipt_code: voterKey.receipt_code,
        },
        election,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, code: "SERVER_ERROR", message: err instanceof Error ? err.message : "Authentication error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
