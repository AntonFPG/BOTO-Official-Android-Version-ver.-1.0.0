import React, { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import {
  LayoutDashboard,
  ListChecks,
  KeyRound,
  Lock,
  BarChart3,
  Plus,
  LogOut,
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  History,
  Trash2,
} from "lucide-react";
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  checkIsAdmin,
  db,
  googleProvider,
  isFirebaseConfigured,
  toIso,
} from "./lib/firebase";
import { buildAdminOverview, buildOfficialResults } from "./lib/resultsComputer";
import { CreateElectionModal } from "./components/CreateElectionModal";
import {
  ElectionHistoryModal,
  isHistoricalElection,
} from "./components/ElectionHistoryModal";
import { OverviewTab } from "./components/OverviewTab";
import { BallotSetupTab } from "./components/BallotSetupTab";
import { VoterKeysTab } from "./components/VoterKeysTab";
import { ResultsAndAuditTab } from "./components/ResultsAndAuditTab";
import { DeviceLocksTab } from "./components/DeviceLocksTab";
import type {
  AdminOverviewResponse,
  AuditLogEntry,
  BallotSubmissionEntry,
  BallotSubmissionRecord,
  Candidate,
  DeviceLockRecord,
  Election,
  ElectionStatus,
  OfficialResultsResponse,
  Position,
  Team,
  VoterKeyRecord,
  VoterKeyStatus,
} from "./types/election";

type TabId = "overview" | "ballot" | "keys" | "locks" | "results";

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>("");

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [voterKeys, setVoterKeys] = useState<VoterKeyRecord[]>([]);
  const [deviceLocks, setDeviceLocks] = useState<DeviceLockRecord[]>([]);
  const [results, setResults] = useState<OfficialResultsResponse | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      setAuthChecked(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const allowed = await checkIsAdmin(
          nextUser.uid,
          nextUser.email,
          nextUser.emailVerified,
        );
        setIsAdmin(allowed);
      } else {
        setIsAdmin(false);
      }
      setAuthChecked(true);
    });
    return () => unsub();
  }, []);

  const loadElections = useCallback(async () => {
    if (!db || !isAdmin) return [];
    const snap = await getDocs(query(collection(db, "elections"), orderBy("createdAt", "desc")));
    const list: Election[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? ""),
        description: String(data.description ?? ""),
        status: (data.status ?? "draft") as ElectionStatus,
        starts_at: toIso(data.startsAt),
        ends_at: toIso(data.endsAt),
        weight_mss: Number(data.weightMss ?? 0.25),
        weight_cs: Number(data.weightCs ?? 0.2),
        weight_pss: Number(data.weightPss ?? 0.25),
        weight_wcs: Number(data.weightWcs ?? 0.1),
        weight_wri: Number(data.weightWri ?? 0.2),
        results_window_minutes: Number(data.resultsWindowMinutes ?? 1440),
        created_by: String(data.createdBy ?? ""),
        created_at: toIso(data.createdAt),
        updated_at: data.updatedAt ? toIso(data.updatedAt) : undefined,
        deleted_at: data.deletedAt ? toIso(data.deletedAt) : null,
        deleted_by: data.deletedBy ? String(data.deletedBy) : null,
        delete_reason: data.deleteReason ? String(data.deleteReason) : null,
      };
    });
    setElections(list);
    const nonDeleted = list.filter((e) => !e.deleted_at);
    setSelectedElectionId((prev) => {
      if (prev && list.some((e) => e.id === prev)) return prev;
      return nonDeleted[0]?.id ?? list[0]?.id ?? "";
    });
    return list;
  }, [isAdmin]);

  const loadElectionDetails = useCallback(
    async (overrideList?: Election[]) => {
      const targetList = overrideList ?? elections;
      const targetElection = targetList.find((e) => e.id === selectedElectionId);
      if (!db || !isAdmin || !selectedElectionId || !targetElection) {
        setOverview(null);
        setTeams([]);
        setPositions([]);
        setCandidates([]);
        setVoterKeys([]);
        setDeviceLocks([]);
        setResults(null);
        setAuditLogs([]);
        setDataError(null);
        return;
      }

      setLoadingData(true);
      setDataError(null);
      try {
        const [teamsSnap, positionsSnap, candidatesSnap, keysSnap, locksSnap, ballotsSnap, logsSnap] =
          await Promise.all([
            getDocs(collection(db, "elections", selectedElectionId, "teams")),
            getDocs(collection(db, "elections", selectedElectionId, "positions")),
            getDocs(collection(db, "elections", selectedElectionId, "candidates")),
            getDocs(
              query(
                collection(db, "voter_keys"),
                where("electionId", "==", selectedElectionId),
              ),
            ),
            getDocs(
              query(
                collection(db, "device_locks"),
                where("electionId", "==", selectedElectionId),
              ),
            ),
            getDocs(
              query(
                collection(db, "ballot_submissions"),
                where("electionId", "==", selectedElectionId),
              ),
            ),
            getDocs(
              query(
                collection(db, "audit_logs"),
                where("electionId", "==", selectedElectionId),
                limit(200),
              ),
            ),
          ]);

        const loadedTeams: Team[] = teamsSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: selectedElectionId,
              name: String(x.name ?? ""),
              short_code: String(x.shortCode ?? ""),
              color_hex: String(x.colorHex ?? "#1E3A8A"),
              tagline: String(x.tagline ?? ""),
              sort_order: Number(x.sortOrder ?? 0),
            };
          })
          .sort((a, b) => a.sort_order - b.sort_order);

        const loadedPositions: Position[] = positionsSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: selectedElectionId,
              title: String(x.title ?? ""),
              description: String(x.description ?? ""),
              max_winners: Number(x.maxWinners ?? 1),
              sort_order: Number(x.sortOrder ?? 0),
            };
          })
          .sort((a, b) => a.sort_order - b.sort_order);

        const loadedCandidates: Candidate[] = candidatesSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: selectedElectionId,
              position_id: String(x.positionId ?? ""),
              team_id: x.teamId ? String(x.teamId) : null,
              full_name: String(x.fullName ?? ""),
              platform_summary: String(x.platformSummary ?? ""),
              sort_order: Number(x.sortOrder ?? 0),
            };
          })
          .sort((a, b) => a.sort_order - b.sort_order);

        const loadedKeys: VoterKeyRecord[] = keysSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: selectedElectionId,
              key_prefix: String(x.keyPrefix ?? ""),
              label_or_group: String(x.labelOrGroup ?? "General"),
              status: (x.status ?? "unused") as VoterKeyStatus,
              scanned_by_uid: x.scannedByUid ? String(x.scannedByUid) : null,
              scanned_at: x.scannedAt ? toIso(x.scannedAt) : null,
              voted_at: x.votedAt ? toIso(x.votedAt) : null,
              receipt_code: x.receiptCode ? String(x.receiptCode) : null,
              device_hash: x.deviceHash ? String(x.deviceHash) : null,
              reset_pending: Boolean(x.resetPending),
              binding_reset_at: x.bindingResetAt ? toIso(x.bindingResetAt) : null,
              binding_reset_by: x.bindingResetBy ? String(x.bindingResetBy) : null,
              voter_email: x.voterEmail ? String(x.voterEmail) : null,
              voter_name: x.voterName ? String(x.voterName) : null,
              revoked_reason: x.revokedReason ? String(x.revokedReason) : null,
              created_at: toIso(x.createdAt),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at));

        const loadedLocks: DeviceLockRecord[] = locksSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            election_id: String(x.electionId ?? selectedElectionId),
            uid: String(x.uid ?? ""),
            key_hash: String(x.keyHash ?? ""),
            device_hash: String(x.deviceHash ?? ""),
            created_at: toIso(x.createdAt),
          };
        });

        const loadedBallots: BallotSubmissionRecord[] = ballotsSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            electionId: String(x.electionId ?? selectedElectionId),
            entries: (Array.isArray(x.entries) ? x.entries : []) as BallotSubmissionEntry[],
            submittedAt: toIso(x.submittedAt),
          };
        });

        const loadedLogs: AuditLogEntry[] = logsSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: String(x.electionId ?? selectedElectionId),
              actor_type: String(x.actorType ?? "system"),
              actor_id: String(x.actorUid ?? ""),
              event_type: String(x.eventType ?? ""),
              details_json: (x.details ?? {}) as Record<string, unknown>,
              created_at: toIso(x.createdAt),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at));

        setTeams(loadedTeams);
        setPositions(loadedPositions);
        setCandidates(loadedCandidates);
        setVoterKeys(loadedKeys);
        setDeviceLocks(loadedLocks);
        setAuditLogs(loadedLogs);
        setOverview(
          buildAdminOverview(
            targetElection,
            loadedTeams,
            loadedPositions,
            loadedCandidates,
            loadedKeys,
            loadedLogs,
          ),
        );
        setResults(
          buildOfficialResults(
            targetElection,
            loadedTeams,
            loadedPositions,
            loadedCandidates,
            loadedKeys,
            loadedBallots,
          ),
        );
      } catch (err) {
        setDataError(
          err instanceof Error ? err.message : "Unable to load election data from Firestore.",
        );
      } finally {
        setLoadingData(false);
      }
    },
    [elections, isAdmin, selectedElectionId],
  );

  useEffect(() => {
    loadElections();
  }, [loadElections]);

  useEffect(() => {
    loadElectionDetails();
  }, [loadElectionDetails]);

  const handleRefreshAll = async () => {
    const fresh = await loadElections();
    await loadElectionDetails(fresh);
  };

  const handleElectionDeleted = async (deletedId: string) => {
    const fresh = await loadElections();
    const nextVisible = fresh.find((e) => e.id !== deletedId && !e.deleted_at);
    setSelectedElectionId(nextVisible?.id ?? "");
    setActiveTab("overview");
    await loadElectionDetails(fresh);
  };

  const handleGoogleSignIn = async () => {
    if (!auth) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  if (!isFirebaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#1E3A8A]/10 p-3 text-[#1E3A8A]">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">BOTO Election Admin</h1>
              <p className="text-xs text-slate-500">Firebase Web Environment Setup Required</p>
            </div>
          </div>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Configure <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">VITE_FIREBASE_API_KEY</code> and{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">VITE_FIREBASE_PROJECT_ID</code> in{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">web-admin/.env</code> or Cloudflare Pages environment variables (see{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">web-admin/.env.example</code>), then redeploy.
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

  if (!user || !isAdmin) {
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

          {user && !isAdmin && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4" /> Commissioner Access Required
              </div>
              <p className="mt-1">
                Signed in as <strong>{user.email}</strong>, which is not yet registered in{" "}
                <code className="font-mono">/admins</code>. Sign in with{" "}
                <code className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</code>.
              </p>
              <button
                onClick={handleSignOut}
                className="mt-3 rounded-lg bg-amber-900 px-3 py-1.5 font-semibold text-white"
              >
                Sign Out
              </button>
            </div>
          )}

          {!user && (
            <div className="mt-6 space-y-4">
              {authError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {authError}
                </div>
              )}
              <p className="text-sm text-slate-600">
                Sign in with your authorized Google account to manage elections, candidate rosters, and voter QR passes.
              </p>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="w-full rounded-xl bg-[#1E3A8A] py-3 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
              >
                {signingIn ? "Opening Google Sign-In..." : "Sign in with Google"}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const currentElection = elections.find((e) => e.id === selectedElectionId) ?? null;
  const comboboxElections = elections.filter((e) => !e.deleted_at);
  const historyCount = elections.filter(isHistoricalElection).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A8A] text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">BOTO Election Admin</h1>
              <p className="text-[11px] text-slate-500">Firebase Real-Time Governance</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(comboboxElections.length > 0 || currentElection?.deleted_at) && (
              <select
                value={selectedElectionId}
                onChange={(e) => setSelectedElectionId(e.target.value)}
                aria-label="Select election"
                className="max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-800 focus:outline-none"
              >
                {currentElection?.deleted_at && (
                  <option value={currentElection.id}>
                    {currentElection.title} (Deleted — View Only)
                  </option>
                )}
                {comboboxElections.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.title} ({el.status})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowHistoryModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <History className="h-4 w-4 text-[#1E3A8A]" />
              <span>History</span>
              {historyCount > 0 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                  {historyCount}
                </span>
              )}
            </button>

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

        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6">
          {(
            [
              ["overview", "Overview", LayoutDashboard],
              ["ballot", "Ballot Setup", ListChecks],
              ["keys", "Voter Keys & QR", KeyRound],
              ["locks", "Device Locks", Lock],
              ["results", "Results & Audit", BarChart3],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = activeTab === id;
            const isClosedOrEnded =
              Boolean(currentElection?.deleted_at) ||
              currentElection?.status === "closed" ||
              currentElection?.status === "archived" ||
              (currentElection?.ends_at
                ? new Date(currentElection.ends_at).getTime() <= Date.now()
                : false);
            const isLockedTab = (id === "ballot" || id === "keys") && isClosedOrEnded;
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
                {isLockedTab && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">
                    <Lock className="h-2.5 w-2.5" /> Locked
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {currentElection?.deleted_at && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            <div className="flex items-center gap-2.5">
              <Trash2 className="h-4 w-4 shrink-0 text-red-600" />
              <div>
                <span className="font-bold">Deleted Election (Read-Only Archive)</span>
                <span className="ml-2 text-xs text-red-700">
                  Deleted on {new Date(currentElection.deleted_at).toLocaleString()}
                  {currentElection.delete_reason ? ` · Reason: ${currentElection.delete_reason}` : ""}
                </span>
              </div>
            </div>
            {comboboxElections.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedElectionId(comboboxElections[0].id)}
                className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                Return to Active Elections
              </button>
            )}
          </div>
        )}

        {activeTab === "overview" && (
          <OverviewTab
            election={currentElection}
            overview={overview}
            ballotsCount={results?.overview.ballots_cast ?? overview?.counts.voted_keys ?? 0}
            onNavigateTab={setActiveTab}
            onRefresh={handleRefreshAll}
            onOpenCreateModal={() => setShowCreateModal(true)}
            onDeleted={handleElectionDeleted}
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

        {activeTab === "locks" && (
          <DeviceLocksTab
            elections={comboboxElections.some((e) => e.id === selectedElectionId) ? comboboxElections : currentElection ? [currentElection, ...comboboxElections] : comboboxElections}
            election={currentElection}
            onSelectElection={setSelectedElectionId}
            voterKeys={voterKeys}
            deviceLocks={deviceLocks}
            loading={loadingData}
            loadError={dataError}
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

      {showHistoryModal && (
        <ElectionHistoryModal
          elections={elections}
          selectedElectionId={selectedElectionId}
          onSelectElection={(id) => {
            setSelectedElectionId(id);
            setActiveTab("overview");
          }}
          onClose={() => setShowHistoryModal(false)}
        />
      )}

      {showCreateModal && (
        <CreateElectionModal
          existingElections={comboboxElections}
          onClose={() => setShowCreateModal(false)}
          onCreated={async (newId) => {
            setShowCreateModal(false);
            setSelectedElectionId(newId);
            setActiveTab("ballot");
            await handleRefreshAll();
          }}
        />
      )}
    </div>
  );
}

export default App;
