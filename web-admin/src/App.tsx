import React, { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  LayoutDashboard,
  ListChecks,
  KeyRound,
  BarChart3,
  Plus,
  LogOut,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import { CreateElectionModal } from "./components/CreateElectionModal";
import { OverviewTab } from "./components/OverviewTab";
import { BallotSetupTab } from "./components/BallotSetupTab";
import { VoterKeysTab } from "./components/VoterKeysTab";
import { ResultsAndAuditTab } from "./components/ResultsAndAuditTab";
import type {
  AdminOverviewResponse,
  AuditLogEntry,
  Candidate,
  Election,
  OfficialResultsResponse,
  Position,
  Team,
  VoterKeyRecord,
} from "./types/election";

type TabId = "overview" | "ballot" | "keys" | "results";

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>("");

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [voterKeys, setVoterKeys] = useState<VoterKeyRecord[]>([]);
  const [results, setResults] = useState<OfficialResultsResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setAuthChecked(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setAuthChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const isAdmin = session?.user?.app_metadata?.role === "admin";

  const loadElections = useCallback(async () => {
    if (!supabase || !isAdmin) return;
    const { data } = await supabase
      .from("elections")
      .select("*")
      .order("created_at", { ascending: false });
    const list = (data ?? []) as Election[];
    setElections(list);
    setSelectedElectionId((prev) => {
      if (prev && list.some((e) => e.id === prev)) return prev;
      return list[0]?.id ?? "";
    });
  }, [isAdmin]);

  const loadElectionDetails = useCallback(async () => {
    if (!supabase || !isAdmin || !selectedElectionId) {
      setOverview(null);
      setTeams([]);
      setPositions([]);
      setCandidates([]);
      setVoterKeys([]);
      setResults(null);
      setAuditLogs([]);
      return;
    }
    setLoadingData(true);
    try {
      const [
        overviewRes,
        teamsRes,
        positionsRes,
        keysRes,
        resultsRes,
        logsRes,
      ] = await Promise.all([
        supabase.rpc("get_admin_election_overview", { p_election_id: selectedElectionId }),
        supabase
          .from("teams")
          .select("*")
          .eq("election_id", selectedElectionId)
          .order("sort_order", { ascending: true }),
        supabase
          .from("positions")
          .select("*")
          .eq("election_id", selectedElectionId)
          .order("sort_order", { ascending: true }),
        supabase
          .from("voter_keys")
          .select("id,election_id,key_prefix,label_or_group,status,scanned_at,voted_at,receipt_code,revoked_reason,created_at")
          .eq("election_id", selectedElectionId)
          .order("created_at", { ascending: false }),
        supabase.rpc("get_official_boto_results", { p_election_id: selectedElectionId }),
        supabase
          .from("audit_logs")
          .select("*")
          .eq("election_id", selectedElectionId)
          .order("id", { ascending: false })
          .limit(200),
      ]);

      if (overviewRes.data?.ok) {
        setOverview(overviewRes.data as AdminOverviewResponse);
      }
      const posList = (positionsRes.data ?? []) as Position[];
      setTeams((teamsRes.data ?? []) as Team[]);
      setPositions(posList);
      setVoterKeys((keysRes.data ?? []) as VoterKeyRecord[]);
      if (resultsRes.data?.ok) {
        setResults(resultsRes.data as OfficialResultsResponse);
      }
      setAuditLogs((logsRes.data ?? []) as AuditLogEntry[]);

      if (posList.length > 0) {
        const { data: candData } = await supabase
          .from("candidates")
          .select("*")
          .in(
            "position_id",
            posList.map((p) => p.id),
          )
          .order("sort_order", { ascending: true });
        setCandidates((candData ?? []) as Candidate[]);
      } else {
        setCandidates([]);
      }
    } finally {
      setLoadingData(false);
    }
  }, [isAdmin, selectedElectionId]);

  useEffect(() => {
    loadElections();
  }, [loadElections]);

  useEffect(() => {
    loadElectionDetails();
  }, [loadElectionDetails]);

  const handleRefreshAll = async () => {
    await loadElections();
    await loadElectionDetails();
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setSigningIn(true);
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSigningIn(false);
    if (error) {
      setAuthError(error.message);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#1E3A8A]/10 p-3 text-[#1E3A8A]">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">BOTO Election Admin</h1>
              <p className="text-xs text-slate-500">Supabase Environment Setup Required</p>
            </div>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Configure <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_URL</code> and{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">VITE_SUPABASE_ANON_KEY</code> in{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">web-admin/.env</code> (copied from{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">.env.example</code>), then reload.
          </p>
          <p className="mt-3 text-xs text-slate-500">
            Never place <code className="font-mono">service_role</code> keys in the frontend bundle.
          </p>
        </div>
      </div>
    );
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking administrator session...
      </div>
    );
  }

  if (!session || !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#1E3A8A] p-2.5 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">BOTO Election Console</h1>
              <p className="text-xs text-slate-500">Authorized Election Commissioners Only</p>
            </div>
          </div>

          {session && !isAdmin && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4" /> Admin Role Claim Missing
              </div>
              <p className="mt-1">
                Signed in as <strong>{session.user.email}</strong>, but{" "}
                <code className="font-mono">app_metadata.role</code> is not set to{" "}
                <code className="font-mono">"admin"</code>.
              </p>
              <button
                onClick={handleSignOut}
                className="mt-3 rounded-lg bg-amber-900 px-3 py-1.5 font-semibold text-white"
              >
                Sign Out
              </button>
            </div>
          )}

          {!session && (
            <form onSubmit={handleSignIn} className="mt-6 space-y-4">
              {authError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {authError}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="commissioner@school.edu"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-800 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={signingIn}
                className="w-full rounded-xl bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
              >
                {signingIn ? "Signing In..." : "Sign In to Admin Portal"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const currentElection = elections.find((e) => e.id === selectedElectionId) ?? null;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A8A] text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">BOTO Election Admin</h1>
              <p className="text-[11px] text-slate-500">Real-Time Election Governance</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {elections.length > 0 && (
              <select
                value={selectedElectionId}
                onChange={(e) => setSelectedElectionId(e.target.value)}
                aria-label="Select election"
                className="max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-800 focus:outline-none"
              >
                {elections.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.title} ({el.status})
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#15296B]"
            >
              <Plus className="h-4 w-4" /> New Election
            </button>

            <button
              onClick={handleRefreshAll}
              disabled={loadingData}
              title="Refresh data"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-4 w-4 ${loadingData ? "animate-spin" : ""}`} />
            </button>

            <button
              onClick={handleSignOut}
              title="Sign Out"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Clean 4-Tab Navigation */}
        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
          {(
            [
              ["overview", "Overview", LayoutDashboard],
              ["ballot", "Ballot Setup", ListChecks],
              ["keys", "Voter Keys & QR", KeyRound],
              ["results", "Results & Audit", BarChart3],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold whitespace-nowrap transition ${
                  active
                    ? "border-[#1E3A8A] text-[#1E3A8A]"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "overview" && (
          <OverviewTab
            election={currentElection}
            overview={overview}
            onNavigateTab={setActiveTab}
            onRefresh={handleRefreshAll}
            onOpenCreateModal={() => setShowCreateModal(true)}
          />
        )}

        {activeTab === "ballot" && (
          <BallotSetupTab
            election={currentElection}
            teams={teams}
            positions={positions}
            candidates={candidates}
            onRefresh={handleRefreshAll}
          />
        )}

        {activeTab === "keys" && (
          <VoterKeysTab
            election={currentElection}
            voterKeys={voterKeys}
            onRefresh={handleRefreshAll}
          />
        )}

        {activeTab === "results" && (
          <ResultsAndAuditTab
            election={currentElection}
            results={results}
            auditLogs={auditLogs}
          />
        )}
      </main>

      {showCreateModal && (
        <CreateElectionModal
          existingElections={elections}
          onClose={() => setShowCreateModal(false)}
          onCreated={async (newId) => {
            setShowCreateModal(false);
            setSelectedElectionId(newId);
            setActiveTab("ballot");
            await loadElections();
          }}
        />
      )}
    </div>
  );
}

export default App;
