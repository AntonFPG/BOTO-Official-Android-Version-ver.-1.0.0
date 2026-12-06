import React, { useMemo, useState } from "react";
import { doc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { QRCodeSVG } from "qrcode.react";
import {
  KeyRound,
  Printer,
  Search,
  Ban,
  PlusCircle,
  CheckCircle2,
  Copy,
  Download,
  Lock,
} from "lucide-react";
import {
  db,
  generatePlaintextVoterKey,
  logAdminEvent,
  maskVoterKey,
  sha256Hex,
} from "../lib/firebase";
import type {
  Election,
  IssuedVoterKey,
  VoterKeyRecord,
  VoterKeyStatus,
} from "../types/election";

interface VoterKeysTabProps {
  election: Election | null;
  voterKeys: VoterKeyRecord[];
  onRefresh: () => void;
}

export const VoterKeysTab: React.FC<VoterKeysTabProps> = ({
  election,
  voterKeys,
  onRefresh,
}) => {
  const [count, setCount] = useState(10);
  const [labelOrGroup, setLabelOrGroup] = useState("General Precinct");
  const [issuing, setIssuing] = useState(false);
  const [issuedBatch, setIssuedBatch] = useState<IssuedVoterKey[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VoterKeyStatus>("all");
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    return voterKeys.filter((k) => {
      if (statusFilter !== "all" && k.status !== statusFilter) return false;
      if (!q) return true;
      return (
        k.key_prefix.toLowerCase().includes(q) ||
        k.label_or_group.toLowerCase().includes(q) ||
        (k.receipt_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [voterKeys, search, statusFilter]);

  if (!election) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-[#111114] dark:text-zinc-400">
        Select or create an election first to provision voter keys and QR passes.
      </div>
    );
  }

  const isLocked =
    Boolean(election.deleted_at) ||
    election.status === "closed" ||
    election.status === "archived" ||
    new Date(election.ends_at).getTime() <= Date.now();

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setIssuing(true);
    setError(null);
    try {
      const targetCount = Math.min(Math.max(count, 1), 250);
      const group = labelOrGroup.trim() || "General";
      const batch = writeBatch(db);
      const createdList: IssuedVoterKey[] = [];

      for (let i = 0; i < targetCount; i++) {
        const plaintext = generatePlaintextVoterKey();
        const keyHash = await sha256Hex(plaintext);
        const keyPrefix = plaintext.slice(0, 9);
        batch.set(doc(db, "voter_keys", keyHash), {
          electionId: election.id,
          keyPrefix,
          labelOrGroup: group,
          status: "unused",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdList.push({
          plaintext_key: plaintext,
          qr_payload: `BOTO1:${plaintext}`,
          key_prefix: keyPrefix,
          label_or_group: group,
        });
      }

      await batch.commit();
      await logAdminEvent(election.id, "VOTER_KEYS_PROVISIONED", {
        count: targetCount,
        labelOrGroup: group,
      });
      setIssuedBatch(createdList);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate keys.");
    } finally {
      setIssuing(false);
    }
  };

  const handleRevoke = async (record: VoterKeyRecord) => {
    if (!db || isLocked) return;
    const reason = window.prompt(
      `Revoke key ${record.key_prefix}...? Enter brief reason:`,
      "Issued in error / replaced",
    );
    if (reason === null) return;
    setError(null);
    try {
      await updateDoc(doc(db, "voter_keys", record.id), {
        status: "revoked",
        revokedReason: reason.trim() || "Revoked by admin",
        updatedAt: serverTimestamp(),
      });
      await logAdminEvent(election.id, "VOTER_KEY_REVOKED", {
        keyPrefix: record.key_prefix,
        reason: reason.trim(),
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to revoke key.");
    }
  };

  const copyText = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore restricted clipboard environments
    }
  };

  const downloadIssuedCsv = () => {
    if (issuedBatch.length === 0) return;
    const header = "plaintext_key,qr_payload,label_or_group,election_title\n";
    const rows = issuedBatch
      .map(
        (item) =>
          `"${item.plaintext_key}","${item.qr_payload}","${item.label_or_group.replace(/"/g, '""')}","${election.title.replace(/"/g, '""')}"`,
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boto-voter-keys-${election.title.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {isLocked && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="rounded-xl bg-amber-100 p-2.5 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">Election Closed — Voter Key Provisioning Locked</div>
            <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-200/80">
              Voting has ended for {election.title}. Key provisioning and revocation are disabled. Voter registry records remain visible below for audit and verification purposes.
            </p>
          </div>
        </div>
      )}

      {!isLocked && (
        <div className="no-print rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111114]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                Generate Voter Keys & Printable QR Passes
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Keys are SHA-256 hashed in browser before saving to Firestore. Print or export this batch right after generating.
              </p>
            </div>
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <form
            onSubmit={handleProvision}
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-4 sm:items-end"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Number of Keys (1–250)
              </label>
              <input
                type="number"
                min={1}
                max={250}
                required
                value={count}
                onChange={(e) => setCount(Number(e.target.value) || 1)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-300"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Precinct / Group Label
              </label>
              <input
                type="text"
                required
                value={labelOrGroup}
                onChange={(e) => setLabelOrGroup(e.target.value)}
                placeholder="e.g., Grade 12 - STEM or District 1"
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-300"
              />
            </div>
            <button
              type="submit"
              disabled={issuing}
              className="boto-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              <PlusCircle className="h-4 w-4" />
              {issuing ? "Generating..." : "Generate QR Batch"}
            </button>
          </form>
        </div>
      )}

      {issuedBatch.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-6 dark:border-emerald-500/30 dark:bg-[#111114]">
          <div className="no-print mb-5 flex flex-col justify-between gap-3 border-b border-zinc-200/80 pb-4 sm:flex-row sm:items-center dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                  Issued {issuedBatch.length} New Voter QR Pass{issuedBatch.length > 1 ? "es" : ""}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Save CSV or print now — plaintext keys are only held in memory for this session.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={downloadIssuedCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" /> Export Batch CSV
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
              >
                <Printer className="h-4 w-4" /> Print QR Pass Sheet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2">
            {issuedBatch.map((item) => (
              <div
                key={item.plaintext_key}
                className="flex items-center gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 break-inside-avoid dark:border-zinc-800 dark:bg-zinc-900/70 print:border-zinc-300 print:bg-white"
              >
                <div className="rounded-lg border border-zinc-200 bg-white p-2">
                  <QRCodeSVG value={item.qr_payload} size={88} level="M" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 print:text-zinc-700">
                    {election.title}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {item.label_or_group}
                  </p>
                  <p className="mt-2 font-mono text-sm font-bold text-zinc-950 tabular-nums dark:text-zinc-50 print:text-zinc-950">
                    {item.plaintext_key}
                  </p>
                  <button
                    type="button"
                    onClick={() => copyText(item.plaintext_key)}
                    className="no-print mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedKey === item.plaintext_key ? "Copied" : "Copy Key"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="no-print rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111114]">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
              Voter Key Registry ({voterKeys.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search prefix, group, receipt..."
                className="rounded-xl border border-zinc-300 py-2 pl-9 pr-3 text-xs focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-300"
              />
            </div>

            <div className="flex rounded-xl border border-zinc-200 bg-zinc-100/70 p-1 dark:border-zinc-800 dark:bg-zinc-900">
              {(["all", "unused", "scanned", "voted", "revoked"] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                    statusFilter === st
                      ? "boto-pill-active"
                      : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <th className="py-2.5 pr-4">Key Prefix</th>
                <th className="py-2.5 pr-4">Group / Precinct</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">Scanned / Voted</th>
                <th className="py-2.5 pr-4">Receipt</th>
                <th className="py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
              {filteredKeys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No matching voter keys found.
                  </td>
                </tr>
              ) : (
                filteredKeys.map((k) => (
                  <tr
                    key={k.id}
                    className="transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                  >
                    <td className="py-2.5 pr-4 font-mono text-xs font-bold text-zinc-950 tabular-nums dark:text-zinc-100">
                      {maskVoterKey(k.key_prefix)}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-zinc-700 dark:text-zinc-300">
                      {k.label_or_group}
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge status={k.status} />
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-zinc-500 dark:text-zinc-400">
                      {k.voted_at
                        ? `Voted ${new Date(k.voted_at).toLocaleString()}`
                        : k.scanned_at
                        ? `Scanned ${new Date(k.scanned_at).toLocaleString()}`
                        : "—"}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                      {k.receipt_code ?? k.revoked_reason ?? "—"}
                    </td>
                    <td className="py-2.5 text-right">
                      {isLocked ? (
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">Locked</span>
                      ) : k.status !== "voted" && k.status !== "revoked" ? (
                        <button
                          onClick={() => handleRevoke(k)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                        >
                          <Ban className="h-3.5 w-3.5" /> Revoke
                        </button>
                      ) : (
                        <span className="text-xs text-zinc-300 dark:text-zinc-600">Locked</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const StatusBadge: React.FC<{ status: VoterKeyStatus }> = ({ status }) => {
  const styles: Record<VoterKeyStatus, string> = {
    unused:
      "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
    scanned:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300",
    voted:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300",
    revoked:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300",
  };
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold capitalize ${styles[status]}`}
    >
      {status}
    </span>
  );
};
