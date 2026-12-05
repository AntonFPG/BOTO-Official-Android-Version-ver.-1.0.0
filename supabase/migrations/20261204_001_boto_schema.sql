-- BOTO Framework Election Platform — Zero-Trust PostgreSQL Schema, RLS, Audit Chain & Atomic RPCs
-- Aligned with: "Development and Validation of the BOTO Framework" (Luab, De La Torre, Lumiguiz, 2026)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. CORE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.elections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 3 AND 160),
    description text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed', 'archived')),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    results_published_at timestamptz,
    weight_mss numeric(5,4) NOT NULL DEFAULT 0.2500 CHECK (weight_mss >= 0 AND weight_mss <= 1),
    weight_cs  numeric(5,4) NOT NULL DEFAULT 0.2000 CHECK (weight_cs >= 0 AND weight_cs <= 1),
    weight_pss numeric(5,4) NOT NULL DEFAULT 0.2500 CHECK (weight_pss >= 0 AND weight_pss <= 1),
    weight_wcs numeric(5,4) NOT NULL DEFAULT 0.1000 CHECK (weight_wcs >= 0 AND weight_wcs <= 1),
    weight_wri numeric(5,4) NOT NULL DEFAULT 0.2000 CHECK (weight_wri >= 0 AND weight_wri <= 1),
    created_by uuid REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT elections_valid_window CHECK (ends_at > starts_at),
    CONSTRAINT elections_weights_sum_one CHECK (
        abs((weight_mss + weight_cs + weight_pss + weight_wcs + weight_wri) - 1.0000) <= 0.0010
    )
);

CREATE TABLE IF NOT EXISTS public.teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
    short_code text NOT NULL CHECK (char_length(trim(short_code)) BETWEEN 1 AND 12),
    color_hex text NOT NULL DEFAULT '#1E3A8A' CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
    tagline text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (election_id, short_code)
);

CREATE TABLE IF NOT EXISTS public.positions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
    description text NOT NULL DEFAULT '',
    max_winners integer NOT NULL DEFAULT 1 CHECK (max_winners >= 1),
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.candidates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    position_id uuid NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    full_name text NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 120),
    platform_summary text NOT NULL DEFAULT '',
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Voter keys store only SHA-256 hash of the issued key; plaintext is shown once at provisioning.
CREATE TABLE IF NOT EXISTS public.voter_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
    key_prefix text NOT NULL,
    key_hash text NOT NULL UNIQUE,
    label_or_group text NOT NULL DEFAULT 'General',
    status text NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'scanned', 'voted', 'revoked')),
    scanned_at timestamptz,
    voted_at timestamptz,
    receipt_code text UNIQUE,
    revoked_reason text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Anonymized ranked preference ballots: strictly ZERO voter_key_id column to guarantee ballot secrecy.
CREATE TABLE IF NOT EXISTS public.ballot_submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
    position_id uuid NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
    is_abstain boolean NOT NULL DEFAULT false,
    ranked_candidate_ids uuid[] NOT NULL DEFAULT '{}',
    submitted_bucket timestamptz NOT NULL DEFAULT date_trunc('hour', now()),
    CONSTRAINT ballot_abstain_or_ranked CHECK (
        (is_abstain = true AND array_length(ranked_candidate_ids, 1) IS NULL)
        OR (is_abstain = false AND array_length(ranked_candidate_ids, 1) >= 1)
    )
);

-- Tamper-evident append-only audit log with SHA-256 hash chaining.
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id bigserial PRIMARY KEY,
    election_id uuid REFERENCES public.elections(id) ON DELETE SET NULL,
    actor_type text NOT NULL CHECK (actor_type IN ('admin', 'voter_auth', 'voter_rpc', 'system')),
    actor_id text NOT NULL,
    event_type text NOT NULL,
    details_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    prev_hash text NOT NULL DEFAULT 'GENESIS',
    entry_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_teams_election ON public.teams(election_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_positions_election ON public.positions(election_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_candidates_position ON public.candidates(position_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_voter_keys_election_status ON public.voter_keys(election_id, status);
CREATE INDEX IF NOT EXISTS idx_ballots_election_position ON public.ballot_submissions(election_id, position_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_election_created ON public.audit_logs(election_id, created_at DESC);

-- ============================================================================
-- 2. AUTH CLAIM HELPERS & IMMUTABLE AUDIT TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

CREATE OR REPLACE FUNCTION public.current_voter_key_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT NULLIF(auth.jwt() ->> 'voter_key_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.current_voter_election_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT NULLIF(auth.jwt() ->> 'election_id', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.compute_audit_hash()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_prev text;
BEGIN
    SELECT entry_hash INTO v_prev
    FROM public.audit_logs
    ORDER BY id DESC
    LIMIT 1;

    NEW.prev_hash := COALESCE(v_prev, 'GENESIS');
    NEW.entry_hash := encode(
        digest(
            NEW.prev_hash || '|' ||
            COALESCE(NEW.election_id::text, '') || '|' ||
            NEW.actor_type || '|' ||
            NEW.actor_id || '|' ||
            NEW.event_type || '|' ||
            NEW.details_json::text || '|' ||
            NEW.created_at::text,
            'sha256'
        ),
        'hex'
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_compute_hash ON public.audit_logs;
CREATE TRIGGER trg_audit_compute_hash
BEFORE INSERT ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.compute_audit_hash();

CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs table is immutable and append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_immutable
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_elections_touch ON public.elections;
CREATE TRIGGER trg_elections_touch
BEFORE UPDATE ON public.elections
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- 3. ROW LEVEL SECURITY (ZERO-TRUST POLICIES)
-- ============================================================================

ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voter_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ballot_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Elections: Admin full access; Voters/Public can only read active/closed elections (not drafts).
DROP POLICY IF EXISTS elections_admin_all ON public.elections;
CREATE POLICY elections_admin_all ON public.elections
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS elections_voter_read ON public.elections;
CREATE POLICY elections_voter_read ON public.elections
    FOR SELECT USING (
        status IN ('active', 'closed')
        AND (public.current_voter_election_id() IS NULL OR id = public.current_voter_election_id())
    );

-- Teams: Admin full access; Voters read teams of active/closed elections.
DROP POLICY IF EXISTS teams_admin_all ON public.teams;
CREATE POLICY teams_admin_all ON public.teams
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS teams_voter_read ON public.teams;
CREATE POLICY teams_voter_read ON public.teams
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.elections e
            WHERE e.id = teams.election_id AND e.status IN ('active', 'closed')
        )
    );

-- Positions: Admin full access; Voters read positions of active/closed elections.
DROP POLICY IF EXISTS positions_admin_all ON public.positions;
CREATE POLICY positions_admin_all ON public.positions
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS positions_voter_read ON public.positions;
CREATE POLICY positions_voter_read ON public.positions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.elections e
            WHERE e.id = positions.election_id AND e.status IN ('active', 'closed')
        )
    );

-- Candidates: Admin full access; Voters read candidates of active/closed elections.
DROP POLICY IF EXISTS candidates_admin_all ON public.candidates;
CREATE POLICY candidates_admin_all ON public.candidates
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS candidates_voter_read ON public.candidates;
CREATE POLICY candidates_voter_read ON public.candidates
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.positions p
            JOIN public.elections e ON e.id = p.election_id
            WHERE p.id = candidates.position_id AND e.status IN ('active', 'closed')
        )
    );

-- Voter keys: Strictly Admin read/revoke (hashes never exposed to anon/voters).
DROP POLICY IF EXISTS voter_keys_admin_all ON public.voter_keys;
CREATE POLICY voter_keys_admin_all ON public.voter_keys
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Ballot submissions: No direct client SELECT/INSERT; exclusively managed via SECURITY DEFINER RPCs.
DROP POLICY IF EXISTS ballots_admin_select ON public.ballot_submissions;
CREATE POLICY ballots_admin_select ON public.ballot_submissions
    FOR SELECT USING (public.is_admin());

-- Audit logs: Admin read-only; inserts performed by trusted RPCs/triggers/service role.
DROP POLICY IF EXISTS audit_logs_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_admin_read ON public.audit_logs
    FOR SELECT USING (public.is_admin());

-- ============================================================================
-- 4. ATOMIC VOTER RPCs
-- ============================================================================

-- Returns authenticated voter status + election schedule + positions/candidates/teams without exposing voter_keys directly.
CREATE OR REPLACE FUNCTION public.get_voter_booth_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_key_id uuid := public.current_voter_key_id();
    v_key public.voter_keys%ROWTYPE;
    v_election public.elections%ROWTYPE;
    v_positions jsonb;
    v_teams jsonb;
BEGIN
    IF v_key_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED', 'message', 'Valid voter token required.');
    END IF;

    SELECT * INTO v_key FROM public.voter_keys WHERE id = v_key_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'KEY_NOT_FOUND', 'message', 'Voter key not found.');
    END IF;

    IF v_key.status = 'revoked' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'KEY_REVOKED', 'message', 'This voter key has been revoked by an administrator.');
    END IF;

    SELECT * INTO v_election FROM public.elections WHERE id = v_key.election_id;
    IF NOT FOUND OR v_election.status = 'draft' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ELECTION_UNAVAILABLE', 'message', 'Election is not yet open.');
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', t.id,
            'name', t.name,
            'short_code', t.short_code,
            'color_hex', t.color_hex,
            'tagline', t.tagline
        ) ORDER BY t.sort_order, t.name
    ), '[]'::jsonb)
    INTO v_teams
    FROM public.teams t
    WHERE t.election_id = v_election.id;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'title', p.title,
            'description', p.description,
            'max_winners', p.max_winners,
            'sort_order', p.sort_order,
            'candidates', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'id', c.id,
                        'full_name', c.full_name,
                        'platform_summary', c.platform_summary,
                        'sort_order', c.sort_order,
                        'team', CASE WHEN tm.id IS NULL THEN NULL ELSE jsonb_build_object(
                            'id', tm.id,
                            'name', tm.name,
                            'short_code', tm.short_code,
                            'color_hex', tm.color_hex
                        ) END
                    ) ORDER BY c.sort_order, c.full_name
                )
                FROM public.candidates c
                LEFT JOIN public.teams tm ON tm.id = c.team_id
                WHERE c.position_id = p.id
            ), '[]'::jsonb)
        ) ORDER BY p.sort_order, p.title
    ), '[]'::jsonb)
    INTO v_positions
    FROM public.positions p
    WHERE p.election_id = v_election.id;

    RETURN jsonb_build_object(
        'ok', true,
        'server_now', now(),
        'voter', jsonb_build_object(
            'key_prefix', v_key.key_prefix,
            'label_or_group', v_key.label_or_group,
            'status', v_key.status,
            'voted_at', v_key.voted_at,
            'receipt_code', v_key.receipt_code
        ),
        'election', jsonb_build_object(
            'id', v_election.id,
            'title', v_election.title,
            'description', v_election.description,
            'status', v_election.status,
            'starts_at', v_election.starts_at,
            'ends_at', v_election.ends_at,
            'results_unlocked', (now() >= v_election.ends_at OR v_election.status = 'closed'),
            'weights', jsonb_build_object(
                'mss', v_election.weight_mss,
                'cs', v_election.weight_cs,
                'pss', v_election.weight_pss,
                'wcs', v_election.weight_wcs,
                'wri', v_election.weight_wri
            )
        ),
        'teams', v_teams,
        'positions', v_positions
    );
END;
$$;

-- Atomic one-key, one-vote ranked ballot submission with full validation and audit logging.
CREATE OR REPLACE FUNCTION public.cast_ranked_ballot(
    p_election_id uuid,
    p_ballots jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_key_id uuid := public.current_voter_key_id();
    v_key public.voter_keys%ROWTYPE;
    v_election public.elections%ROWTYPE;
    v_position_ids uuid[];
    v_entry jsonb;
    v_pos_id uuid;
    v_is_abstain boolean;
    v_ranked_ids uuid[];
    v_expected_candidates uuid[];
    v_distinct_count int;
    v_receipt text;
    v_seen_positions uuid[] := '{}';
BEGIN
    IF v_key_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED', 'message', 'Voter authentication required.');
    END IF;

    -- Lock voter key row to eliminate race conditions / concurrent double submissions.
    SELECT * INTO v_key
    FROM public.voter_keys
    WHERE id = v_key_id AND election_id = p_election_id
    FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
        VALUES (p_election_id, 'voter_rpc', v_key_id::text, 'ANOMALY_KEY_MISMATCH', jsonb_build_object('reason', 'Key does not belong to election'));
        RETURN jsonb_build_object('ok', false, 'code', 'KEY_MISMATCH', 'message', 'Voter key does not match this election.');
    END IF;

    IF v_key.status = 'revoked' THEN
        INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
        VALUES (p_election_id, 'voter_rpc', v_key.key_prefix, 'ANOMALY_REVOKED_ATTEMPT', jsonb_build_object('key_id', v_key.id));
        RETURN jsonb_build_object('ok', false, 'code', 'KEY_REVOKED', 'message', 'This voter key has been revoked.');
    END IF;

    IF v_key.status = 'voted' THEN
        INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
        VALUES (p_election_id, 'voter_rpc', v_key.key_prefix, 'ANOMALY_DUPLICATE_ATTEMPT', jsonb_build_object('key_id', v_key.id, 'previous_receipt', v_key.receipt_code));
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'ALREADY_VOTED',
            'message', 'A ballot has already been cast with this voter key.',
            'receipt_code', v_key.receipt_code,
            'voted_at', v_key.voted_at
        );
    END IF;

    SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND OR v_election.status <> 'active' THEN
        INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
        VALUES (p_election_id, 'voter_rpc', v_key.key_prefix, 'ANOMALY_ELECTION_INACTIVE', jsonb_build_object('status', COALESCE(v_election.status, 'missing')));
        RETURN jsonb_build_object('ok', false, 'code', 'ELECTION_NOT_ACTIVE', 'message', 'Voting is currently closed.');
    END IF;

    IF now() < v_election.starts_at OR now() > v_election.ends_at THEN
        INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
        VALUES (p_election_id, 'voter_rpc', v_key.key_prefix, 'ANOMALY_OUT_OF_WINDOW', jsonb_build_object('server_now', now(), 'starts_at', v_election.starts_at, 'ends_at', v_election.ends_at));
        RETURN jsonb_build_object('ok', false, 'code', 'OUT_OF_WINDOW', 'message', 'Ballot cannot be cast outside the official election window.');
    END IF;

    SELECT array_agg(id ORDER BY sort_order) INTO v_position_ids
    FROM public.positions
    WHERE election_id = p_election_id;

    IF v_position_ids IS NULL OR array_length(v_position_ids, 1) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'EMPTY_BALLOT', 'message', 'No positions configured for this election.');
    END IF;

    IF jsonb_typeof(p_ballots) <> 'array' OR jsonb_array_length(p_ballots) <> array_length(v_position_ids, 1) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INCOMPLETE_BALLOT', 'message', 'All positions must be ranked or explicitly abstained.');
    END IF;

    -- Validate every position entry before inserting any ballot row.
    FOR v_entry IN SELECT * FROM jsonb_array_elements(p_ballots)
    LOOP
        v_pos_id := (v_entry ->> 'position_id')::uuid;
        v_is_abstain := COALESCE((v_entry ->> 'is_abstain')::boolean, false);

        IF NOT (v_pos_id = ANY(v_position_ids)) OR (v_pos_id = ANY(v_seen_positions)) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'INVALID_POSITION', 'message', 'Duplicate or invalid position on ballot.');
        END IF;
        v_seen_positions := array_append(v_seen_positions, v_pos_id);

        SELECT array_agg(id) INTO v_expected_candidates
        FROM public.candidates
        WHERE position_id = v_pos_id;

        IF v_is_abstain THEN
            v_ranked_ids := '{}';
        ELSE
            IF v_expected_candidates IS NULL OR array_length(v_expected_candidates, 1) = 0 THEN
                RETURN jsonb_build_object('ok', false, 'code', 'NO_CANDIDATES', 'message', 'Cannot rank a position with no candidates.');
            END IF;

            SELECT array_agg(val::uuid) INTO v_ranked_ids
            FROM jsonb_array_elements_text(COALESCE(v_entry -> 'ranked_candidate_ids', '[]'::jsonb)) AS t(val);

            SELECT count(DISTINCT x) INTO v_distinct_count
            FROM unnest(COALESCE(v_ranked_ids, '{}')) AS x;

            IF v_ranked_ids IS NULL
               OR array_length(v_ranked_ids, 1) <> array_length(v_expected_candidates, 1)
               OR v_distinct_count <> array_length(v_expected_candidates, 1)
               OR NOT (v_ranked_ids <@ v_expected_candidates AND v_expected_candidates <@ v_ranked_ids)
            THEN
                RETURN jsonb_build_object(
                    'ok', false,
                    'code', 'INVALID_RANKING',
                    'message', 'Each active position must either rank all candidates uniquely or be marked as Abstain.'
                );
            END IF;
        END IF;
    END LOOP;

    -- Persist anonymized ballot rows (zero voter_key_id link).
    FOR v_entry IN SELECT * FROM jsonb_array_elements(p_ballots)
    LOOP
        v_pos_id := (v_entry ->> 'position_id')::uuid;
        v_is_abstain := COALESCE((v_entry ->> 'is_abstain')::boolean, false);
        IF v_is_abstain THEN
            v_ranked_ids := '{}';
        ELSE
            SELECT array_agg(val::uuid) INTO v_ranked_ids
            FROM jsonb_array_elements_text(v_entry -> 'ranked_candidate_ids') AS t(val);
        END IF;

        INSERT INTO public.ballot_submissions(election_id, position_id, is_abstain, ranked_candidate_ids)
        VALUES (p_election_id, v_pos_id, v_is_abstain, COALESCE(v_ranked_ids, '{}'));
    END LOOP;

    v_receipt := 'RCPT-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 10));

    UPDATE public.voter_keys
    SET status = 'voted',
        voted_at = now(),
        receipt_code = v_receipt
    WHERE id = v_key.id;

    INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
    VALUES (
        p_election_id,
        'voter_rpc',
        v_key.key_prefix,
        'BALLOT_CAST',
        jsonb_build_object('receipt_code', v_receipt, 'positions_count', array_length(v_position_ids, 1))
    );

    RETURN jsonb_build_object(
        'ok', true,
        'receipt_code', v_receipt,
        'voted_at', now(),
        'ends_at', v_election.ends_at
    );
END;
$$;

-- ============================================================================
-- 5. SERVER-SIDE BOTO MATHEMATICAL ENGINE & TIME-GATED RESULTS RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_official_boto_results(p_election_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_election public.elections%ROWTYPE;
    v_is_admin boolean := public.is_admin();
    v_voter_election uuid := public.current_voter_election_id();
    v_total_keys int := 0;
    v_voted_keys int := 0;
    v_scanned_keys int := 0;
    v_positions_out jsonb := '[]'::jsonb;
    v_pos RECORD;
    v_cand RECORD;
    v_cand_ids uuid[];
    v_m int;
    v_n_valid int;
    v_n_abstain int;
    v_top_k int;
    v_rank_counts int[];
    v_first_votes int[];
    v_max_first int;
    v_second_first int;
    v_runner_up int;
    v_borda_scores numeric[];
    v_approval_scores int[];
    v_copeland_wins numeric[];
    v_copeland_ties int[];
    v_tmp_first int;
    v_tmp_borda numeric;
    v_tmp_approval int;
    v_pairwise_matrix jsonb;
    v_mss numeric;
    v_cs numeric;
    v_pss numeric;
    v_wcs numeric;
    v_wri numeric;
    v_avg_rank numeric;
    v_boto_score numeric;
    v_cand_results jsonb;
    v_sorted_results jsonb;
    v_irv_rounds jsonb;
    v_irv_winner uuid;
    v_active boolean[];
    v_round_num int;
    v_round_counts int[];
    v_active_ballots int;
    v_min_votes int;
    v_elim_idx int;
    v_winner_idx int;
    v_b record;
    v_i int;
    v_j int;
    v_pos_i int;
    v_pos_j int;
    v_i_beats_j int;
    v_j_beats_i int;
    v_team_standings jsonb;
BEGIN
    SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Election not found.');
    END IF;

    -- Authorization check: must be admin or authenticated voter of this election.
    IF NOT v_is_admin AND (v_voter_election IS NULL OR v_voter_election <> p_election_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Authentication required to inspect election status.');
    END IF;

    SELECT
        count(*),
        count(*) FILTER (WHERE status = 'voted'),
        count(*) FILTER (WHERE status = 'scanned')
    INTO v_total_keys, v_voted_keys, v_scanned_keys
    FROM public.voter_keys
    WHERE election_id = p_election_id AND status <> 'revoked';

    -- Time-gate enforcement for non-admins: never leak tallies before ends_at!
    IF NOT v_is_admin AND now() < v_election.ends_at AND v_election.status <> 'closed' THEN
        RETURN jsonb_build_object(
            'ok', true,
            'unlocked', false,
            'server_now', now(),
            'ends_at', v_election.ends_at,
            'election_title', v_election.title,
            'message', 'Official BOTO rankings are sealed until the voting window closes.'
        );
    END IF;

    -- Compute BOTO indicators and 5 comparative systems per position.
    FOR v_pos IN
        SELECT * FROM public.positions
        WHERE election_id = p_election_id
        ORDER BY sort_order, title
    LOOP
        SELECT array_agg(id ORDER BY sort_order, full_name)
        INTO v_cand_ids
        FROM public.candidates
        WHERE position_id = v_pos.id;

        v_m := COALESCE(array_length(v_cand_ids, 1), 0);

        SELECT
            count(*) FILTER (WHERE is_abstain = false),
            count(*) FILTER (WHERE is_abstain = true)
        INTO v_n_valid, v_n_abstain
        FROM public.ballot_submissions
        WHERE election_id = p_election_id AND position_id = v_pos.id;

        IF v_m = 0 THEN
            v_positions_out := v_positions_out || jsonb_build_array(
                jsonb_build_object(
                    'position_id', v_pos.id,
                    'title', v_pos.title,
                    'max_winners', v_pos.max_winners,
                    'valid_ballots', v_n_valid,
                    'abstentions', v_n_abstain,
                    'candidates', '[]'::jsonb,
                    'irv_rounds', '[]'::jsonb,
                    'pairwise_matrix', '[]'::jsonb
                )
            );
            CONTINUE;
        END IF;

        v_top_k := LEAST(3, v_m);
        v_first_votes := array_fill(0, ARRAY[v_m]);
        v_borda_scores := array_fill(0::numeric, ARRAY[v_m]);
        v_approval_scores := array_fill(0, ARRAY[v_m]);
        v_copeland_wins := array_fill(0::numeric, ARRAY[v_m]);
        v_copeland_ties := array_fill(0, ARRAY[v_m]);

        -- Precompute first-choice, Borda, Approval counts across valid ranked ballots.
        FOR v_i IN 1..v_m LOOP
            SELECT
                count(*) FILTER (WHERE array_position(ranked_candidate_ids, v_cand_ids[v_i]) = 1),
                COALESCE(SUM(v_m - array_position(ranked_candidate_ids, v_cand_ids[v_i])), 0),
                count(*) FILTER (WHERE array_position(ranked_candidate_ids, v_cand_ids[v_i]) <= v_top_k)
            INTO v_tmp_first, v_tmp_borda, v_tmp_approval
            FROM public.ballot_submissions
            WHERE election_id = p_election_id AND position_id = v_pos.id AND is_abstain = false;

            v_first_votes[v_i] := v_tmp_first;
            v_borda_scores[v_i] := v_tmp_borda;
            v_approval_scores[v_i] := v_tmp_approval;
        END LOOP;

        -- Highest and runner-up first-choice counts for WCS.
        v_max_first := 0;
        v_second_first := 0;
        FOR v_i IN 1..v_m LOOP
            IF v_first_votes[v_i] >= v_max_first THEN
                v_second_first := v_max_first;
                v_max_first := v_first_votes[v_i];
            ELSIF v_first_votes[v_i] > v_second_first THEN
                v_second_first := v_first_votes[v_i];
            END IF;
        END LOOP;

        -- Pairwise Copeland matrix.
        v_pairwise_matrix := '[]'::jsonb;
        FOR v_i IN 1..v_m LOOP
            FOR v_j IN (v_i + 1)..v_m LOOP
                SELECT
                    count(*) FILTER (WHERE array_position(ranked_candidate_ids, v_cand_ids[v_i]) < array_position(ranked_candidate_ids, v_cand_ids[v_j])),
                    count(*) FILTER (WHERE array_position(ranked_candidate_ids, v_cand_ids[v_j]) < array_position(ranked_candidate_ids, v_cand_ids[v_i]))
                INTO v_i_beats_j, v_j_beats_i
                FROM public.ballot_submissions
                WHERE election_id = p_election_id AND position_id = v_pos.id AND is_abstain = false;

                IF v_i_beats_j > v_j_beats_i THEN
                    v_copeland_wins[v_i] := v_copeland_wins[v_i] + 1;
                ELSIF v_j_beats_i > v_i_beats_j THEN
                    v_copeland_wins[v_j] := v_copeland_wins[v_j] + 1;
                ELSE
                    v_copeland_wins[v_i] := v_copeland_wins[v_i] + 0.5;
                    v_copeland_wins[v_j] := v_copeland_wins[v_j] + 0.5;
                    v_copeland_ties[v_i] := v_copeland_ties[v_i] + 1;
                    v_copeland_ties[v_j] := v_copeland_ties[v_j] + 1;
                END IF;

                v_pairwise_matrix := v_pairwise_matrix || jsonb_build_array(
                    jsonb_build_object(
                        'candidate_a_id', v_cand_ids[v_i],
                        'candidate_b_id', v_cand_ids[v_j],
                        'a_beats_b', v_i_beats_j,
                        'b_beats_a', v_j_beats_i
                    )
                );
            END LOOP;
        END LOOP;

        -- Instant-Runoff Voting (IRV) simulation.
        v_irv_rounds := '[]'::jsonb;
        v_irv_winner := NULL;
        v_active := array_fill(true, ARRAY[v_m]);
        v_round_num := 1;

        IF v_n_valid > 0 THEN
            WHILE v_round_num <= v_m LOOP
                v_round_counts := array_fill(0, ARRAY[v_m]);
                v_active_ballots := 0;

                FOR v_b IN
                    SELECT ranked_candidate_ids
                    FROM public.ballot_submissions
                    WHERE election_id = p_election_id AND position_id = v_pos.id AND is_abstain = false
                LOOP
                    FOR v_j IN 1..COALESCE(array_length(v_b.ranked_candidate_ids, 1), 0) LOOP
                        v_pos_i := array_position(v_cand_ids, v_b.ranked_candidate_ids[v_j]);
                        IF v_pos_i IS NOT NULL AND v_active[v_pos_i] THEN
                            v_round_counts[v_pos_i] := v_round_counts[v_pos_i] + 1;
                            v_active_ballots := v_active_ballots + 1;
                            EXIT;
                        END IF;
                    END LOOP;
                END LOOP;

                v_winner_idx := NULL;
                v_min_votes := 2147483647;
                v_elim_idx := NULL;

                FOR v_i IN 1..v_m LOOP
                    IF v_active[v_i] THEN
                        IF v_active_ballots > 0 AND v_round_counts[v_i] > (v_active_ballots::numeric / 2.0) THEN
                            v_winner_idx := v_i;
                        END IF;
                        IF v_round_counts[v_i] < v_min_votes THEN
                            v_min_votes := v_round_counts[v_i];
                            v_elim_idx := v_i;
                        END IF;
                    END IF;
                END LOOP;

                v_irv_rounds := v_irv_rounds || jsonb_build_array(
                    jsonb_build_object(
                        'round', v_round_num,
                        'counts', (
                            SELECT jsonb_agg(
                                jsonb_build_object(
                                    'candidate_id', v_cand_ids[idx],
                                    'votes', v_round_counts[idx],
                                    'active', v_active[idx]
                                ) ORDER BY idx
                            )
                            FROM generate_series(1, v_m) AS idx
                        ),
                        'eliminated_candidate_id', CASE WHEN v_winner_idx IS NULL AND v_elim_idx IS NOT NULL THEN v_cand_ids[v_elim_idx] ELSE NULL END,
                        'winner_candidate_id', CASE WHEN v_winner_idx IS NOT NULL THEN v_cand_ids[v_winner_idx] ELSE NULL END
                    )
                );

                IF v_winner_idx IS NOT NULL THEN
                    v_irv_winner := v_cand_ids[v_winner_idx];
                    EXIT;
                END IF;

                IF v_elim_idx IS NULL THEN
                    EXIT;
                END IF;

                v_active[v_elim_idx] := false;
                v_round_num := v_round_num + 1;
            END LOOP;
        END IF;

        -- Build per-candidate BOTO & comparative scores.
        v_cand_results := '[]'::jsonb;
        FOR v_i IN 1..v_m LOOP
            SELECT c.id, c.full_name, c.platform_summary, c.sort_order,
                   tm.id AS team_id, tm.name AS team_name, tm.short_code AS team_short_code, tm.color_hex AS team_color_hex
            INTO v_cand
            FROM public.candidates c
            LEFT JOIN public.teams tm ON tm.id = c.team_id
            WHERE c.id = v_cand_ids[v_i];

            IF v_n_valid = 0 THEN
                v_mss := 0; v_cs := 0; v_pss := 0; v_wcs := 0; v_wri := 0; v_avg_rank := v_m;
            ELSE
                SELECT COALESCE(AVG(array_position(ranked_candidate_ids, v_cand.id)), v_m)
                INTO v_avg_rank
                FROM public.ballot_submissions
                WHERE election_id = p_election_id AND position_id = v_pos.id AND is_abstain = false;

                v_mss := v_first_votes[v_i]::numeric / v_n_valid::numeric;
                v_cs := v_approval_scores[v_i]::numeric / v_n_valid::numeric;
                v_pss := CASE WHEN v_m <= 1 THEN 1 ELSE (v_m::numeric - v_avg_rank) / (v_m - 1)::numeric END;

                v_runner_up := CASE WHEN v_first_votes[v_i] = v_max_first THEN v_second_first ELSE v_max_first END;
                v_wcs := GREATEST(0::numeric, (v_first_votes[v_i] - v_runner_up)::numeric / v_n_valid::numeric);

                v_wri := CASE
                    WHEN v_m <= 1 THEN 1
                    ELSE v_borda_scores[v_i] / ((v_m - 1)::numeric * v_n_valid::numeric)
                END;
            END IF;

            v_boto_score :=
                (v_election.weight_mss * v_mss) +
                (v_election.weight_cs  * v_cs) +
                (v_election.weight_pss * v_pss) +
                (v_election.weight_wcs * v_wcs) +
                (v_election.weight_wri * v_wri);

            v_cand_results := v_cand_results || jsonb_build_array(
                jsonb_build_object(
                    'candidate_id', v_cand.id,
                    'full_name', v_cand.full_name,
                    'platform_summary', v_cand.platform_summary,
                    'sort_order', v_cand.sort_order,
                    'team', CASE WHEN v_cand.team_id IS NULL THEN NULL ELSE jsonb_build_object(
                        'id', v_cand.team_id,
                        'name', v_cand.team_name,
                        'short_code', v_cand.team_short_code,
                        'color_hex', v_cand.team_color_hex
                    ) END,
                    'raw_indicators', jsonb_build_object(
                        'mss', round(v_mss, 4),
                        'cs', round(v_cs, 4),
                        'pss', round(v_pss, 4),
                        'wcs', round(v_wcs, 4),
                        'wri', round(v_wri, 4)
                    ),
                    'weighted_indicators', jsonb_build_object(
                        'mss', round(v_election.weight_mss * v_mss, 4),
                        'cs', round(v_election.weight_cs * v_cs, 4),
                        'pss', round(v_election.weight_pss * v_pss, 4),
                        'wcs', round(v_election.weight_wcs * v_wcs, 4),
                        'wri', round(v_election.weight_wri * v_wri, 4)
                    ),
                    'boto_score', round(v_boto_score, 4),
                    'comparative', jsonb_build_object(
                        'plurality_votes', v_first_votes[v_i],
                        'borda_score', v_borda_scores[v_i],
                        'approval_votes', v_approval_scores[v_i],
                        'copeland_score', v_copeland_wins[v_i],
                        'is_irv_winner', (v_irv_winner = v_cand.id)
                    )
                )
            );
        END LOOP;

        -- Deterministic ranking & tie-break: BOTO Score DESC -> MSS DESC -> PSS DESC -> Copeland DESC -> sort_order ASC.
        SELECT COALESCE(jsonb_agg(
            elem || jsonb_build_object('boto_rank', rn)
            ORDER BY rn
        ), '[]'::jsonb)
        INTO v_sorted_results
        FROM (
            SELECT
                elem,
                row_number() OVER (
                    ORDER BY
                        (elem ->> 'boto_score')::numeric DESC,
                        (elem -> 'raw_indicators' ->> 'mss')::numeric DESC,
                        (elem -> 'raw_indicators' ->> 'pss')::numeric DESC,
                        (elem -> 'comparative' ->> 'copeland_score')::numeric DESC,
                        (elem ->> 'sort_order')::int ASC
                ) AS rn
            FROM jsonb_array_elements(v_cand_results) AS elem
        ) ranked;

        v_positions_out := v_positions_out || jsonb_build_array(
            jsonb_build_object(
                'position_id', v_pos.id,
                'title', v_pos.title,
                'max_winners', v_pos.max_winners,
                'valid_ballots', v_n_valid,
                'abstentions', v_n_abstain,
                'candidates', v_sorted_results,
                'irv_rounds', v_irv_rounds,
                'pairwise_matrix', v_pairwise_matrix
            )
        );
    END LOOP;

    -- Aggregate Team Standings across positions.
    SELECT COALESCE(jsonb_agg(row_to_json(ts) ORDER BY ts.seats_won DESC, ts.avg_boto_score DESC), '[]'::jsonb)
    INTO v_team_standings
    FROM (
        SELECT
            COALESCE(c -> 'team' ->> 'id', 'independent') AS team_id,
            COALESCE(c -> 'team' ->> 'name', 'Independent') AS team_name,
            COALESCE(c -> 'team' ->> 'short_code', 'IND') AS short_code,
            COALESCE(c -> 'team' ->> 'color_hex', '#64748B') AS color_hex,
            count(*) AS total_candidates,
            count(*) FILTER (WHERE (c ->> 'boto_rank')::int <= (p ->> 'max_winners')::int) AS seats_won,
            round(AVG((c ->> 'boto_score')::numeric), 4) AS avg_boto_score
        FROM jsonb_array_elements(v_positions_out) AS p,
             jsonb_array_elements(p -> 'candidates') AS c
        GROUP BY 1, 2, 3, 4
    ) ts;

    RETURN jsonb_build_object(
        'ok', true,
        'unlocked', true,
        'server_now', now(),
        'election', jsonb_build_object(
            'id', v_election.id,
            'title', v_election.title,
            'description', v_election.description,
            'status', v_election.status,
            'starts_at', v_election.starts_at,
            'ends_at', v_election.ends_at,
            'weights', jsonb_build_object(
                'mss', v_election.weight_mss,
                'cs', v_election.weight_cs,
                'pss', v_election.weight_pss,
                'wcs', v_election.weight_wcs,
                'wri', v_election.weight_wri
            )
        ),
        'overview', jsonb_build_object(
            'total_eligible_keys', v_total_keys,
            'scanned_keys', v_scanned_keys,
            'ballots_cast', v_voted_keys,
            'turnout_percent', CASE WHEN v_total_keys = 0 THEN 0 ELSE round((v_voted_keys::numeric / v_total_keys::numeric) * 100, 1) END
        ),
        'team_standings', v_team_standings,
        'positions', v_positions_out
    );
END;
$$;

-- ============================================================================
-- 6. ADMIN OVERVIEW & LIFECYCLE RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_election_overview(p_election_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_election public.elections%ROWTYPE;
    v_teams_count int;
    v_positions_count int;
    v_candidates_count int;
    v_total_keys int;
    v_unused_keys int;
    v_scanned_keys int;
    v_voted_keys int;
    v_revoked_keys int;
    v_anomaly_count int;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Admin role required.');
    END IF;

    SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Election not found.');
    END IF;

    SELECT count(*) INTO v_teams_count FROM public.teams WHERE election_id = p_election_id;
    SELECT count(*) INTO v_positions_count FROM public.positions WHERE election_id = p_election_id;
    SELECT count(*) INTO v_candidates_count
    FROM public.candidates c JOIN public.positions p ON p.id = c.position_id
    WHERE p.election_id = p_election_id;

    SELECT
        count(*),
        count(*) FILTER (WHERE status = 'unused'),
        count(*) FILTER (WHERE status = 'scanned'),
        count(*) FILTER (WHERE status = 'voted'),
        count(*) FILTER (WHERE status = 'revoked')
    INTO v_total_keys, v_unused_keys, v_scanned_keys, v_voted_keys, v_revoked_keys
    FROM public.voter_keys WHERE election_id = p_election_id;

    SELECT count(*) INTO v_anomaly_count
    FROM public.audit_logs
    WHERE election_id = p_election_id AND event_type LIKE 'ANOMALY_%';

    RETURN jsonb_build_object(
        'ok', true,
        'server_now', now(),
        'readiness', jsonb_build_object(
            'has_teams', v_teams_count > 0,
            'has_positions', v_positions_count > 0,
            'has_candidates', v_candidates_count > 0,
            'has_voter_keys', (v_total_keys - v_revoked_keys) > 0,
            'schedule_valid', v_election.ends_at > v_election.starts_at
        ),
        'counts', jsonb_build_object(
            'teams', v_teams_count,
            'positions', v_positions_count,
            'candidates', v_candidates_count,
            'total_keys', v_total_keys,
            'unused_keys', v_unused_keys,
            'scanned_keys', v_scanned_keys,
            'voted_keys', v_voted_keys,
            'revoked_keys', v_revoked_keys,
            'anomalies', v_anomaly_count
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_log_event(
    p_election_id uuid,
    p_event_type text,
    p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin role required';
    END IF;

    INSERT INTO public.audit_logs(election_id, actor_type, actor_id, event_type, details_json)
    VALUES (
        p_election_id,
        'admin',
        COALESCE(auth.jwt() ->> 'email', auth.uid()::text, 'admin'),
        p_event_type,
        COALESCE(p_details, '{}'::jsonb)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_voter_booth_context() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cast_ranked_ballot(uuid, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_official_boto_results(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_election_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_log_event(uuid, text, jsonb) TO authenticated;
