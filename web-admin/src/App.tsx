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
  RefreshCw,
  AlertCircle,
  History,
  Trash2,
  Sun,
  Moon,
  Mail,
  Archive,
  ChevronDown,
  X,
} from "lucide-react";
import {
  auth,
  checkIsAdmin,
  db,
  googleProvider,
  isFirebaseConfigured,
  maskEmail,
  toIso,
} from "./lib/firebase";
import { buildAdminOverview, buildOfficialResults } from "./lib/resultsComputer";
import { CreateElectionModal } from "./components/CreateElectionModal";
import {
  ElectionHistoryModal,
  isHistoricalElection,
} from "./components/ElectionHistoryModal";
import { ResetAllDataModal } from "./components/ResetAllDataModal";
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
const VALID_TABS: readonly TabId[] = ["overview", "ballot", "keys", "locks", "results"];

function getInitialUrlState(): { tab: TabId; electionId: string } {
  if (typeof window === "undefined") return { tab: "overview", electionId: "" };
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("tab") as TabId | null;
  const tab: TabId = rawTab && VALID_TABS.includes(rawTab) ? rawTab : "overview";
  const electionId = (params.get("election") ?? "").trim();
  return { tab, electionId };
}

function getInitialDarkMode(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const saved = window.localStorage.getItem("boto-theme");
    if (saved === "dark") return true;
    if (saved === "light") return false;
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
}

export function App() {
  const [isDark, setIsDark] = useState<boolean>(getInitialDarkMode);
  const initialUrl = getInitialUrlState();

  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<TabId>(initialUrl.tab);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

  const [elections, setElections] = useState<Election[]>([]);
  const [selectedElectionId, setSelectedElectionId] = useState<string>(initialUrl.electionId);
  const [closedNotice, setClosedNotice] = useState<{ id: string; title: string } | null>(null);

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
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", activeTab);
    if (selectedElectionId) {
      url.searchParams.set("election", selectedElectionId);
    } else {
      url.searchParams.delete("election");
    }
    window.history.replaceState(null, "", url.toString());
  }, [activeTab, selectedElectionId]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    try {
      window.localStorage.setItem("boto-theme", isDark ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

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
    const activeElections = list.filter((e) => !isHistoricalElection(e));
    setSelectedElectionId((prev) => {
      if (prev && list.some((e) => e.id === prev)) return prev;
      return activeElections[0]?.id ?? "";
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
        const fetchAuditLogs = async () => {
          try {
            return await getDocs(
              query(
                collection(db!, "audit_logs"),
                where("electionId", "==", selectedElectionId),
                orderBy("createdAt", "desc"),
                limit(200),
              ),
            );
          } catch {
            // Fallback while composite index (electionId ASC, createdAt DESC) is building
            return await getDocs(
              query(
                collection(db!, "audit_logs"),
                where("electionId", "==", selectedElectionId),
                limit(200),
              ),
            );
          }
        };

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
            fetchAuditLogs(),
          ]);

        const loadedTeams: Team[] = teamsSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              election_id: selectedElectionId,
              name: String(x.name ?? ""),
              short_code: String(x.shortCode ?? ""),
              color_hex: String(x.colorHex ?? "#18181B"),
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
              expires_at: x.expiresAt ? toIso(x.expiresAt) : null,
              ttl_seconds:
                typeof x.ttlSeconds === "number" && Number.isFinite(x.ttlSeconds)
                  ? x.ttlSeconds
                  : null,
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
        setLastSyncedAt(new Date());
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
    const nextActive = fresh.find((e) => e.id !== deletedId && !isHistoricalElection(e));
    setSelectedElectionId(nextActive?.id ?? "");
    setActiveTab("overview");
    setClosedNotice(null);
  };

  const handleElectionClosed = async (closedId: string, closedTitle: string) => {
    const fresh = await loadElections();
    const nextActive = fresh.find((e) => e.id !== closedId && !isHistoricalElection(e));
    setSelectedElectionId(nextActive?.id ?? "");
    setActiveTab("overview");
    setClosedNotice({ id: closedId, title: closedTitle });
  };

  const handleAllDataWiped = async () => {
    setElections([]);
    setSelectedElectionId("");
    setOverview(null);
    setTeams([]);
    setPositions([]);
    setCandidates([]);
    setVoterKeys([]);
    setDeviceLocks([]);
    setResults(null);
    setAuditLogs([]);
    setClosedNotice(null);
    setDataError(null);
    setActiveTab("overview");
    await loadElections();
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

  const toggleTheme = () => setIsDark((prev) => !prev);

  if (!isFirebaseConfigured) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-[#FAFAFA] p-6 sm:p-10 dark:bg-[#09090B]">
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? "Switch to Chalk light mode" : "Switch to Obsidian dark mode"}
          className="boto-surface absolute right-6 top-6 flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="boto-surface w-full max-w-lg rounded-3xl p-8 sm:p-10">
          <div className="flex items-center gap-4">
            <img
              src="/icon-192x192.png"
              alt="BOTO"
              className="h-12 w-12 rounded-2xl ring-1 ring-zinc-950/10 dark:ring-white/10"
            />
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
                BOTO VOTING SYSTEM
              </p>
              <h1 className="mt-0.5 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
                Election Admin Setup
              </h1>
            </div>
          </div>
          <p className="mt-6 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Configure{" "}
            <code className="boto-inset rounded-md px-2 py-0.5 font-mono text-xs text-zinc-900 dark:text-zinc-200">
              VITE_FIREBASE_API_KEY
            </code>{" "}
            and{" "}
            <code className="boto-inset rounded-md px-2 py-0.5 font-mono text-xs text-zinc-900 dark:text-zinc-200">
              VITE_FIREBASE_PROJECT_ID
            </code>{" "}
            in{" "}
            <code className="boto-inset rounded-md px-2 py-0.5 font-mono text-xs text-zinc-900 dark:text-zinc-200">
              web-admin/.env
            </code>{" "}
            or Cloudflare Pages environment variables (see{" "}
            <code className="boto-inset rounded-md px-2 py-0.5 font-mono text-xs text-zinc-900 dark:text-zinc-200">
              web-admin/.env.example
            </code>
            ), then redeploy.
          </p>
        </div>
      </div>
    );
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#FAFAFA] text-sm text-zinc-500 dark:bg-[#09090B] dark:text-zinc-400">
        <img
          src="/icon-192x192.png"
          alt="BOTO"
          className="h-12 w-12 rounded-2xl ring-1 ring-zinc-950/10 dark:ring-white/10"
        />
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em]">
          Checking administrator session...
        </span>
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-[#FAFAFA] p-6 sm:p-10 dark:bg-[#09090B]">
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? "Switch to Chalk light mode" : "Switch to Obsidian dark mode"}
          className="boto-surface absolute right-6 top-6 flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="boto-surface w-full max-w-md rounded-3xl p-8 sm:p-10">
          <div className="flex items-center gap-4">
            <img
              src="/icon-192x192.png"
              alt="BOTO"
              className="h-12 w-12 rounded-2xl ring-1 ring-zinc-950/10 dark:ring-white/10"
            />
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
                BOTO VOTING SYSTEM
              </p>
              <h1 className="mt-0.5 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
                Election Console
              </h1>
            </div>
          </div>

          <div className="my-7 h-px bg-zinc-200/70 dark:bg-white/[0.06]" />

          {user && !isAdmin && (
            <div className="rounded-2xl bg-amber-50 p-5 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="h-4 w-4" /> Commissioner Access Required
              </div>
              <p className="mt-2 text-[13px] leading-relaxed">
                This email is not an admin. Please sign in with an authorized administrator account.
              </p>
              <button
                onClick={handleSignOut}
                className="mt-4 h-10 rounded-xl bg-amber-900 px-4 text-sm font-semibold text-white transition hover:bg-amber-800 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
              >
                Sign Out
              </button>
            </div>
          )}

          {!user && (
            <div className="space-y-6">
              {authError && (
                <div className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {authError}
                </div>
              )}
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                Sign in with your authorized Google account to manage elections, candidate rosters, voter QR passes, and audited tallies.
              </p>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="boto-btn-primary h-11 w-full rounded-xl text-sm font-semibold disabled:opacity-50"
              >
                {signingIn ? "Opening Google Sign-In..." : "Sign in with Google"}
              </button>
              <p className="text-center font-mono text-[11px] uppercase tracking-[0.08em] text-zinc-400 dark:text-zinc-500">
                Authorized Election Commissioners Only
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const currentElection = elections.find((e) => e.id === selectedElectionId) ?? null;
  const comboboxElections = elections.filter((e) => !isHistoricalElection(e));
  const isViewingHistoryElection = Boolean(
    currentElection && isHistoricalElection(currentElection),
  );
  const currentHistoryLabel = currentElection?.deleted_at
    ? "Deleted"
    : currentElection?.status === "closed"
    ? "Closed"
    : currentElection?.status === "archived"
    ? "Archived"
    : "Ended";
  const historyCount = elections.filter(isHistoricalElection).length;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 dark:bg-[#09090B] dark:text-zinc-50">
      {/* Floating Pill Header — unified with Android BOTO minimalist chrome */}
      <header className="no-print z-30 mx-auto max-w-7xl px-4 pt-3 sm:sticky sm:top-4 sm:px-8 sm:pt-0">
        <div className="boto-surface overflow-hidden rounded-2xl bg-white/95 backdrop-blur-md dark:bg-[#111114]/95">
          {/* Tier 1: Global Brand, Sync Status, Account Identity & System Utilities */}
          <div className="flex flex-wrap items-center justify-between gap-3.5 px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <img
                src="/icon-192x192.png"
                alt="BOTO"
                className="h-10 w-10 shrink-0 rounded-xl ring-1 ring-zinc-950/10 dark:ring-white/10"
              />
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold tracking-tight text-zinc-950 sm:text-lg dark:text-zinc-50">
                  BOTO Admin
                </h1>
                <p className="truncate font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                  Firebase Election Governance
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {lastSyncedAt
                    ? `Synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                    : "Connected"}
                </span>
                {user.email && (
                  <span
                    className="boto-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                    aria-label="Signed-in administrator email"
                  >
                    <Mail className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                    {maskEmail(user.email)}
                  </span>
                )}
              </div>

              <span
                aria-hidden="true"
                className="hidden h-5 w-px bg-zinc-200/80 sm:block dark:bg-white/[0.08]"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  title={isDark ? "Switch to Chalk light mode" : "Switch to Obsidian dark mode"}
                  aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                  className="boto-inset flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={handleRefreshAll}
                  disabled={loadingData}
                  title="Refresh data"
                  aria-label="Refresh data"
                  className="boto-inset flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-950 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingData ? "animate-spin" : ""}`} />
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="boto-inset flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 transition hover:bg-zinc-200/80 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Tier 2: Election Context Switcher Bar (Left) & Isolated Destructive Action (Right) */}
          <div className="grid grid-cols-2 gap-2.5 border-t border-zinc-200/60 bg-zinc-50/70 px-4 py-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 dark:border-white/[0.06] dark:bg-white/[0.02]">
            <div className="contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-wrap sm:items-center sm:gap-2.5">
              {(comboboxElections.length > 0 || isViewingHistoryElection) && (
                <div className="relative col-span-2 w-full sm:w-auto sm:min-w-[330px] sm:max-w-[460px]">
                  <select
                    value={selectedElectionId}
                    onChange={(e) => {
                      setSelectedElectionId(e.target.value);
                      setClosedNotice(null);
                    }}
                    aria-label="Select election"
                    className="h-10 w-full appearance-none rounded-xl border border-zinc-300/90 bg-white pl-4 pr-10 text-sm font-semibold text-zinc-900 transition focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-300"
                  >
                    {isViewingHistoryElection && currentElection && (
                      <option value={currentElection.id}>
                        {currentElection.title} ({currentHistoryLabel} — History)
                      </option>
                    )}
                    {comboboxElections.map((el) => (
                      <option key={el.id} value={el.id}>
                        {el.title} ({el.status})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowHistoryModal(true)}
                className="boto-inset-raised inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold text-zinc-700 ring-1 ring-zinc-950/[0.06] transition hover:bg-zinc-100 max-sm:order-2 max-sm:w-full max-sm:px-3.5 dark:text-zinc-200 dark:ring-white/[0.07] dark:hover:bg-zinc-800"
              >
                <History className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
                <span>History</span>
                {historyCount > 0 && (
                  <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-700 tabular-nums dark:bg-zinc-700/80 dark:text-zinc-200">
                    {historyCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="boto-btn-primary inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold max-sm:order-1 max-sm:col-span-2 max-sm:w-full"
              >
                <Plus className="h-4 w-4 shrink-0" /> New Election
              </button>
            </div>

            <div className="flex items-center max-sm:order-3 sm:border-l sm:border-zinc-200/70 sm:pl-4 dark:sm:border-white/[0.07]">
              <button
                type="button"
                onClick={() => setShowResetModal(true)}
                title="Reset All Election Data"
                aria-label="Reset All Election Data"
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm font-medium text-zinc-500 transition hover:bg-red-500/10 hover:text-red-700 max-sm:w-full max-sm:bg-red-500/[0.08] max-sm:text-red-600 max-sm:ring-1 max-sm:ring-red-500/15 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-300 max-sm:dark:bg-red-500/10 max-sm:dark:text-red-400 max-sm:dark:ring-red-400/15"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>Reset Data</span>
              </button>
            </div>
          </div>

          {/* Tier 3: Primary Navigation Tabs */}
          <nav
            aria-label="Election sections"
            className="flex items-center gap-1.5 overflow-x-auto border-t border-zinc-200/60 px-4 py-2.5 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-5 dark:border-white/[0.06]"
          >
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
              const isBallotFrozen =
                Boolean(currentElection) &&
                (currentElection?.status !== "draft" || isClosedOrEnded);
              const isLockedTab =
                (id === "ballot" && isBallotFrozen) || (id === "keys" && isClosedOrEnded);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap transition ${
                    active
                      ? "boto-pill-active shadow-2xs"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                  {isLockedTab && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] ${
                        active
                          ? "bg-amber-400/20 text-amber-300 dark:bg-amber-600/20 dark:text-amber-800"
                          : "bg-amber-500/15 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                      }`}
                    >
                      <Lock className="h-2.5 w-2.5" /> Locked
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-8 sm:pt-8">
        {closedNotice && (
          <div
            role="status"
            className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-emerald-500/10 px-5 py-4 text-sm text-emerald-950 dark:bg-emerald-500/12 dark:text-emerald-200"
          >
            <div className="flex items-center gap-3">
              <Archive className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <span className="font-semibold">{closedNotice.title}</span> was closed, results unlocked, and moved to Election History.
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setClosedNotice(null);
                  setShowHistoryModal(true);
                }}
                className="boto-inset-raised h-9 rounded-xl px-3.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
              >
                View in History
              </button>
              <button
                type="button"
                onClick={() => setClosedNotice(null)}
                className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                aria-label="Dismiss closed election notice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {currentElection?.deleted_at && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-red-500/10 px-5 py-4 text-sm text-red-900 dark:bg-red-500/12 dark:text-red-200">
            <div className="flex items-center gap-3">
              <Trash2 className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <span className="font-semibold">Deleted Election (Read-Only Archive)</span>
                <span className="ml-2 text-[13px] text-red-700/90 dark:text-red-300/90">
                  Deleted on {new Date(currentElection.deleted_at).toLocaleString()}
                  {currentElection.delete_reason ? ` · Reason: ${currentElection.delete_reason}` : ""}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedElectionId(comboboxElections[0]?.id ?? "")}
              className="boto-inset-raised h-9 rounded-xl px-3.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/60"
            >
              {comboboxElections.length > 0 ? "Return to Active Elections" : "Exit Archive View"}
            </button>
          </div>
        )}

        {isViewingHistoryElection && currentElection && !currentElection.deleted_at && (
          <div className="boto-surface mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4 text-sm text-zinc-900 dark:text-zinc-100">
            <div className="flex items-center gap-3">
              <History className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
              <div>
                <span className="font-semibold">
                  {currentHistoryLabel} Election (Viewing from History)
                </span>
                <span className="ml-2 text-[13px] text-zinc-500 dark:text-zinc-400">
                  Removed from active selection · Results and audit logs remain inspectable.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedElectionId(comboboxElections[0]?.id ?? "")}
              className="boto-inset h-9 rounded-xl px-3.5 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {comboboxElections.length > 0 ? "Return to Active Elections" : "Exit History View"}
            </button>
          </div>
        )}

        {activeTab === "overview" && (
          <OverviewTab
            election={currentElection}
            overview={overview}
            ballotsCount={results?.overview.ballots_cast ?? overview?.counts.voted_keys ?? 0}
            historyCount={historyCount}
            onNavigateTab={setActiveTab}
            onRefresh={handleRefreshAll}
            onOpenCreateModal={() => setShowCreateModal(true)}
            onOpenHistoryModal={() => setShowHistoryModal(true)}
            onDeleted={handleElectionDeleted}
            onClosed={handleElectionClosed}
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
            elections={
              comboboxElections.some((e) => e.id === selectedElectionId)
                ? comboboxElections
                : currentElection
                ? [currentElection, ...comboboxElections]
                : comboboxElections
            }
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
            setClosedNotice(null);
            setActiveTab("overview");
          }}
          onOpenResetModal={() => {
            setShowHistoryModal(false);
            setShowResetModal(true);
          }}
          onClose={() => setShowHistoryModal(false)}
        />
      )}

      {showResetModal && (
        <ResetAllDataModal
          onClose={() => setShowResetModal(false)}
          onWiped={handleAllDataWiped}
        />
      )}

      {showCreateModal && (
        <CreateElectionModal
          existingElections={elections.filter((e) => !e.deleted_at)}
          onClose={() => setShowCreateModal(false)}
          onCreated={async (newId) => {
            setShowCreateModal(false);
            setClosedNotice(null);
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
