export type ElectionStatus = "draft" | "active" | "closed" | "archived";
export type VoterKeyStatus = "unused" | "scanned" | "voted" | "revoked";

export interface BotoWeights {
  mss: number;
  cs: number;
  pss: number;
  wcs: number;
  wri: number;
}

export interface Election {
  id: string;
  title: string;
  description: string;
  status: ElectionStatus;
  starts_at: string;
  ends_at: string;
  weight_mss: number;
  weight_cs: number;
  weight_pss: number;
  weight_wcs: number;
  weight_wri: number;
  results_window_minutes: number;
  created_by: string;
  created_at: string;
  updated_at?: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_reason?: string | null;
}

export interface Team {
  id: string;
  election_id: string;
  name: string;
  short_code: string;
  color_hex: string;
  tagline: string;
  sort_order: number;
}

export interface Position {
  id: string;
  election_id: string;
  title: string;
  description: string;
  max_winners: number;
  sort_order: number;
}

export interface Candidate {
  id: string;
  election_id: string;
  position_id: string;
  team_id: string | null;
  full_name: string;
  platform_summary: string;
  sort_order: number;
  team?: Team | null;
}

export interface VoterKeyRecord {
  id: string;
  election_id: string;
  key_prefix: string;
  label_or_group: string;
  status: VoterKeyStatus;
  scanned_by_uid: string | null;
  scanned_at: string | null;
  voted_at: string | null;
  receipt_code: string | null;
  device_hash: string | null;
  reset_pending: boolean;
  binding_reset_at: string | null;
  binding_reset_by: string | null;
  voter_email: string | null;
  voter_name: string | null;
  revoked_reason: string | null;
  expires_at: string | null;
  ttl_seconds: number | null;
  created_at: string;
}

export interface DeviceLockRecord {
  id: string;
  election_id: string;
  uid: string;
  key_hash: string;
  device_hash: string;
  created_at: string;
}

export interface IssuedVoterKey {
  plaintext_key: string;
  qr_payload: string;
  key_prefix: string;
  label_or_group: string;
  expires_at: string | null;
  ttl_seconds: number | null;
}

export interface BallotSubmissionEntry {
  positionId: string;
  abstain: boolean;
  rankedCandidateIds: string[];
}

export interface BallotSubmissionRecord {
  id: string;
  electionId: string;
  entries: BallotSubmissionEntry[];
  submittedAt: string;
}

export interface AuditLogEntry {
  id: string;
  election_id: string;
  actor_type: string;
  actor_id: string;
  event_type: string;
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface AdminOverviewResponse {
  ok: boolean;
  server_now: string;
  readiness: {
    has_teams: boolean;
    has_positions: boolean;
    has_candidates: boolean;
    has_voter_keys: boolean;
    schedule_valid: boolean;
  };
  counts: {
    teams: number;
    positions: number;
    candidates: number;
    total_keys: number;
    unused_keys: number;
    scanned_keys: number;
    voted_keys: number;
    revoked_keys: number;
    expired_keys?: number;
    anomalies: number;
  };
}

export interface CandidateResult {
  candidate_id: string;
  full_name: string;
  platform_summary: string;
  sort_order: number;
  team: {
    id: string;
    name: string;
    short_code: string;
    color_hex: string;
  } | null;
  raw_indicators: {
    mss: number;
    cs: number;
    pss: number;
    wcs: number;
    wri: number;
  };
  weighted_indicators: {
    mss: number;
    cs: number;
    pss: number;
    wcs: number;
    wri: number;
  };
  boto_score: number;
  boto_rank: number;
  is_tied?: boolean;
  comparative: {
    plurality_votes: number;
    borda_score: number;
    approval_votes: number;
    copeland_score: number;
    is_irv_winner: boolean;
  };
}

export interface IrvRound {
  round: number;
  counts: Array<{
    candidate_id: string;
    votes: number;
    active: boolean;
  }>;
  eliminated_candidate_id: string | null;
  winner_candidate_id: string | null;
}

export interface PairwiseMatch {
  candidate_a_id: string;
  candidate_b_id: string;
  a_beats_b: number;
  b_beats_a: number;
}

export interface PositionResults {
  position_id: string;
  title: string;
  max_winners: number;
  valid_ballots: number;
  abstentions: number;
  candidates: CandidateResult[];
  irv_rounds: IrvRound[];
  pairwise_matrix: PairwiseMatch[];
}

export interface TeamStanding {
  team_id: string;
  team_name: string;
  short_code: string;
  color_hex: string;
  total_candidates: number;
  seats_won: number;
  avg_boto_score: number;
}

export interface OfficialResultsResponse {
  ok: boolean;
  unlocked: boolean;
  server_now: string;
  election: {
    id: string;
    title: string;
    description: string;
    status: ElectionStatus;
    starts_at: string;
    ends_at: string;
    weights: BotoWeights;
  };
  overview: {
    total_eligible_keys: number;
    scanned_keys: number;
    ballots_cast: number;
    turnout_percent: number;
  };
  team_standings: TeamStanding[];
  positions: PositionResults[];
}
