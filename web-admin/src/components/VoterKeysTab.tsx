import React, { useEffect, useMemo, useRef, useState } from "react";
import { Timestamp, doc, serverTimestamp, updateDoc } from "firebase/firestore";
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
  ImageDown,
  Lock,
  Clock,
  AlertTriangle,
  X,
} from "lucide-react";
import {
  commitChunkedOps,
  db,
  generatePlaintextVoterKey,
  logAdminEvent,
  maskVoterKey,
  sanitizeCsvCell,
  sha256Hex,
  type BatchOp,
} from "../lib/firebase";
import {
  buildQrPassFilename,
  buildStoredZip,
  renderQrPassPngBlob,
  sanitizeFileSlug,
  triggerBlobDownload,
} from "../lib/qrExport";
import { isVoterKeyExpired } from "../lib/resultsComputer";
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

type ExpiryPreset =
  | "election_end"
  | "15m"
  | "30m"
  | "1h"
  | "4h"
  | "24h"
  | "custom";

type FilterStatus = "all" | "unused" | "scanned" | "voted" | "expired" | "revoked";

const PRESET_SECONDS: Record<Exclude<ExpiryPreset, "election_end" | "custom">, number> = {
  "15m": 15 * 60,
  "30m": 30 * 60,
  "1h": 60 * 60,
  "4h": 4 * 60 * 60,
  "24h": 24 * 60 * 60,
};

function formatRemainingDuration(expiresAtIso: string, nowMs: number): string {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (diffMs <= 0) return "Expired";
  const totalMin = Math.ceil(diffMs / 60000);
  if (totalMin < 60) return `${totalMin}m left`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}

export const VoterKeysTab: React.FC<VoterKeysTabProps> = ({
  election,
  voterKeys,
  onRefresh,
}) => {
  const [count, setCount] = useState(10);
  const [labelOrGroup, setLabelOrGroup] = useState("General Precinct");
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("election_end");
  const [customValue, setCustomValue] = useState(30);
  const [customUnit, setCustomUnit] = useState<"minutes" | "hours">("minutes");

  const [issuing, setIssuing] = useState(false);
  const [issuedBatch, setIssuedBatch] = useState<IssuedVoterKey[]>([]);
  const [batchSaved, setBatchSaved] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [exportingImages, setExportingImages] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const qrContainerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [revokeTarget, setRevokeTarget] = useState<VoterKeyRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("Issued in error / replaced");
  const [revoking, setRevoking] = useState(false);

  // Refresh live expiration countdowns every 30 seconds
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Warn before closing/reloading tab if a newly issued batch has not been exported/printed yet
  useEffect(() => {
    if (issuedBatch.length === 0 || batchSaved) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [issuedBatch.length, batchSaved]);

  // Escape key closes Revoke modal
  useEffect(() => {
    if (!revokeTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !revoking) {
        setRevokeTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [revokeTarget, revoking]);

  const computedExpiryPreview = useMemo(() => {
    if (!election) return null;
    const electionEndMs = new Date(election.ends_at).getTime();
    if (expiryPreset === "election_end") {
      return {
        expiresAtDate: new Date(electionEndMs),
        ttlSeconds: null as number | null,
        clampedToClose: false,
      };
    }
    const rawSeconds =
      expiryPreset === "custom"
        ? Math.max(
            60,
            Math.min(
              604800,
              Math.round((Number(customValue) || 1) * (customUnit === "hours" ? 3600 : 60)),
            ),
          )
        : PRESET_SECONDS[expiryPreset];
    const requestedMs = nowMs + rawSeconds * 1000;
    const clampedToClose = requestedMs > electionEndMs;
    const effectiveMs = Math.min(requestedMs, electionEndMs);
    const effectiveTtl = Math.max(
      60,
      Math.min(604800, Math.floor((effectiveMs - nowMs) / 1000)),
    );
    return {
      expiresAtDate: new Date(effectiveMs),
      ttlSeconds: clampedToClose ? effectiveTtl : rawSeconds,
      clampedToClose,
    };
  }, [election, expiryPreset, customValue, customUnit, nowMs]);

  const filteredKeys = useMemo(() => {
    if (!election) return [];
    const q = search.trim().toLowerCase();
    return voterKeys.filter((k) => {
      const expired = isVoterKeyExpired(k, election, nowMs);
      if (statusFilter === "expired") {
        if (!expired) return false;
      } else if (statusFilter === "unused") {
        if (k.status !== "unused" || expired) return false;
      } else if (statusFilter !== "all") {
        if (k.status !== statusFilter) return false;
      }
      if (!q) return true;
      return (
        k.key_prefix.toLowerCase().includes(q) ||
        k.label_or_group.toLowerCase().includes(q) ||
        (k.receipt_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [voterKeys, election, search, statusFilter, nowMs]);

  const expiredCount = useMemo(() => {
    if (!election) return 0;
    return voterKeys.filter((k) => isVoterKeyExpired(k, election, nowMs)).length;
  }, [voterKeys, election, nowMs]);

  if (!election) {
    return (
      <div className="boto-surface rounded-2xl p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Select or create an election first to provision voter keys and QR passes.
      </div>
    );
  }

  const isLocked =
    Boolean(election.deleted_at) ||
    election.status === "closed" ||
    election.status === "archived" ||
    new Date(election.ends_at).getTime() <= nowMs;

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setIssuing(true);
    setError(null);
    try {
      const targetCount = Math.min(Math.max(count, 1), 250);
      const group = labelOrGroup.trim() || "General";

      const electionEndMs = new Date(election.ends_at).getTime();
      const generationNowMs = Date.now();

      let expiresAtDate: Date | null = null;
      let ttlSeconds: number | null = null;

      if (expiryPreset === "election_end") {
        // Default: Match election close time
        expiresAtDate = new Date(electionEndMs);
        ttlSeconds = null;
      } else {
        const requestedSeconds =
          expiryPreset === "custom"
            ? Math.round((Number(customValue) || 1) * (customUnit === "hours" ? 3600 : 60))
            : PRESET_SECONDS[expiryPreset];
        if (requestedSeconds < 60 || requestedSeconds > 604800) {
          throw new Error("Custom expiration timer must be between 1 minute and 7 days.");
        }
        const effectiveMs = Math.min(generationNowMs + requestedSeconds * 1000, electionEndMs);
        if (effectiveMs <= generationNowMs + 5_000) {
          throw new Error("Election closes too soon to issue new expiring QR passes.");
        }
        expiresAtDate = new Date(effectiveMs);
        ttlSeconds = Math.max(
          60,
          Math.min(604800, Math.floor((effectiveMs - generationNowMs) / 1000)),
        );
      }

      const expiresAtIso = expiresAtDate.toISOString();
      const expiresAtTimestamp = Timestamp.fromDate(expiresAtDate);
      const ops: BatchOp[] = [];
      const createdList: IssuedVoterKey[] = [];

      for (let i = 0; i < targetCount; i++) {
        const plaintext = generatePlaintextVoterKey();
        const keyHash = await sha256Hex(plaintext);
        const keyPrefix = plaintext.slice(0, 9);
        const keyRef = doc(db, "voter_keys", keyHash);
        const docPayload: Record<string, unknown> = {
          electionId: election.id,
          keyPrefix,
          labelOrGroup: group,
          status: "unused",
          expiresAt: expiresAtTimestamp,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (ttlSeconds !== null) {
          docPayload.ttlSeconds = ttlSeconds;
        }
        ops.push((b) => b.set(keyRef, docPayload));
        createdList.push({
          plaintext_key: plaintext,
          qr_payload: `BOTO1:${plaintext}`,
          key_prefix: keyPrefix,
          label_or_group: group,
          expires_at: expiresAtIso,
          ttl_seconds: ttlSeconds,
        });
      }

      await commitChunkedOps(db, ops, 400);
      await logAdminEvent(election.id, "VOTER_KEYS_PROVISIONED", {
        count: targetCount,
        labelOrGroup: group,
        expiryPreset,
        expiresAt: expiresAtIso,
        ttlSeconds,
      });
      setIssuedBatch(createdList);
      setBatchSaved(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate keys.");
    } finally {
      setIssuing(false);
    }
  };

  const openRevokeModal = (record: VoterKeyRecord) => {
    if (isLocked) return;
    setRevokeTarget(record);
    setRevokeReason("Issued in error / replaced");
    setError(null);
  };

  const handleConfirmRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked || !revokeTarget || revoking) return;
    setRevoking(true);
    setError(null);
    try {
      const cleanedReason = revokeReason.trim() || "Revoked by admin";
      await updateDoc(doc(db, "voter_keys", revokeTarget.id), {
        status: "revoked",
        revokedReason: cleanedReason,
        updatedAt: serverTimestamp(),
      });
      await logAdminEvent(election.id, "VOTER_KEY_REVOKED", {
        keyPrefix: revokeTarget.key_prefix,
        reason: cleanedReason,
      });
      setRevokeTarget(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to revoke key.");
    } finally {
      setRevoking(false);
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
    const header =
      "plaintext_key,qr_payload,label_or_group,election_title,expires_at_iso,ttl_seconds\n";
    const rows = issuedBatch
      .map((item) =>
        [
          sanitizeCsvCell(item.plaintext_key),
          sanitizeCsvCell(item.qr_payload),
          sanitizeCsvCell(item.label_or_group),
          sanitizeCsvCell(election.title),
          sanitizeCsvCell(item.expires_at ?? election.ends_at),
          sanitizeCsvCell(item.ttl_seconds ?? ""),
        ].join(","),
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boto-voter-keys-${election.title.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBatchSaved(true);
  };

  const handlePrintBatch = () => {
    setBatchSaved(true);
    window.print();
  };

  const downloadSingleQrImage = async (item: IssuedVoterKey) => {
    const svg = qrContainerRefs.current.get(item.plaintext_key)?.querySelector("svg");
    if (!svg) {
      setError("QR code preview is not ready yet. Please try again.");
      return;
    }
    setError(null);
    setDownloadingKey(item.plaintext_key);
    try {
      const pngBlob = await renderQrPassPngBlob(svg, {
        electionTitle: election.title,
        item,
      });
      triggerBlobDownload(pngBlob, buildQrPassFilename(item));
      if (issuedBatch.length === 1) {
        setBatchSaved(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export QR code image.");
    } finally {
      setDownloadingKey(null);
    }
  };

  const downloadAllQrImages = async () => {
    if (issuedBatch.length === 0 || exportingImages) return;
    if (issuedBatch.length === 1) {
      await downloadSingleQrImage(issuedBatch[0]);
      return;
    }
    setError(null);
    setExportingImages({ done: 0, total: issuedBatch.length });
    try {
      const files: Array<{ name: string; data: Uint8Array }> = [];
      for (let i = 0; i < issuedBatch.length; i++) {
        const item = issuedBatch[i];
        const svg = qrContainerRefs.current.get(item.plaintext_key)?.querySelector("svg");
        if (!svg) {
          throw new Error("One or more QR previews could not be rendered.");
        }
        const pngBlob = await renderQrPassPngBlob(svg, {
          electionTitle: election.title,
          item,
        });
        const buffer = await pngBlob.arrayBuffer();
        files.push({
          name: buildQrPassFilename(item),
          data: new Uint8Array(buffer),
        });
        setExportingImages({ done: i + 1, total: issuedBatch.length });
      }
      const zipBytes = buildStoredZip(files);
      const zipBlob = new Blob([zipBytes], { type: "application/zip" });
      const slug = sanitizeFileSlug(election.title, "election");
      triggerBlobDownload(zipBlob, `boto-qr-passes-${slug}.zip`);
      setBatchSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export QR image archive.");
    } finally {
      setExportingImages(null);
    }
  };

  return (
    <div className="space-y-8">
      {isLocked && (
        <div className="flex items-start gap-4 rounded-2xl bg-amber-500/10 p-5 text-amber-900 dark:bg-amber-500/12 dark:text-amber-200">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold">Election Closed — Voter Key Provisioning Locked</div>
            <p className="mt-1 text-[13px] leading-relaxed text-amber-800/85 dark:text-amber-200/85">
              Voting has ended for {election.title}. Key provisioning and revocation are disabled. Voter registry records remain visible below for audit and verification purposes.
            </p>
          </div>
        </div>
      )}

      {!isLocked && (
        <div className="no-print boto-surface rounded-2xl p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                Generate Voter Keys & Printable QR Passes
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Keys are SHA-256 hashed in browser before saving to Firestore. Unscanned QR passes expire at the configured timer; scanned passes stay valid until polls close.
              </p>
            </div>
          </div>

          {error && (
            <div className="mt-5 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:bg-red-500/12 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleProvision} className="mt-6 space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end md:gap-5">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Keys (1–250)
                </label>
                <input
                  type="number"
                  min={1}
                  max={250}
                  required
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value) || 1)}
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>

              <div className="md:col-span-4">
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Precinct / Group Label
                </label>
                <input
                  type="text"
                  required
                  value={labelOrGroup}
                  onChange={(e) => setLabelOrGroup(e.target.value)}
                  placeholder="e.g., Grade 12 - STEM or District 1"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>

              {/* QR Expiration Timer directly adjacent to Precinct / Group Label */}
              <div className="md:col-span-4">
                <label
                  htmlFor="qr-expiry-preset"
                  className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  <Clock className="h-3.5 w-3.5 text-zinc-400" />
                  QR Expiration Timer
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="qr-expiry-preset"
                    value={expiryPreset}
                    onChange={(e) => setExpiryPreset(e.target.value as ExpiryPreset)}
                    className="h-10 w-full rounded-xl border border-zinc-300/90 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-300"
                  >
                    <option value="election_end">Match election close time (Default)</option>
                    <option value="15m">15 minutes</option>
                    <option value="30m">30 minutes</option>
                    <option value="1h">1 hour</option>
                    <option value="4h">4 hours</option>
                    <option value="24h">24 hours</option>
                    <option value="custom">Custom duration...</option>
                  </select>
                </div>
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={issuing}
                  className="boto-btn-primary inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
                >
                  <PlusCircle className="h-4 w-4" />
                  {issuing ? "Generating..." : "Generate"}
                </button>
              </div>
            </div>

            {expiryPreset === "custom" && (
              <div className="boto-inset flex flex-wrap items-center gap-3 rounded-xl px-4 py-3.5">
                <span className="text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                  Custom scan window:
                </span>
                <input
                  type="number"
                  min={1}
                  max={customUnit === "hours" ? 168 : 10080}
                  value={customValue}
                  onChange={(e) => setCustomValue(Math.max(1, Number(e.target.value) || 1))}
                  aria-label="Custom expiration duration"
                  className="h-9 w-24 rounded-lg border border-zinc-300/90 bg-white px-3 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:bg-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value as "minutes" | "hours")}
                  aria-label="Custom expiration unit"
                  className="h-9 rounded-lg border border-zinc-300/90 bg-white px-3 text-sm font-medium text-zinc-800 focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:bg-zinc-900 dark:text-zinc-100"
                >
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                </select>
                <span className="text-[13px] text-zinc-500 dark:text-zinc-400">
                  (Min 1 min, max 7 days, capped at election close)
                </span>
              </div>
            )}

            {computedExpiryPreview && (
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-zinc-500 dark:text-zinc-400">
                <Clock className="h-4 w-4 shrink-0 text-zinc-400" />
                <span>
                  Unscanned passes in this batch will expire at{" "}
                  <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                    {computedExpiryPreview.expiresAtDate.toLocaleString()}
                  </strong>
                  {computedExpiryPreview.clampedToClose
                    ? " (clamped to election close time)"
                    : expiryPreset === "election_end"
                    ? " (matches election close)"
                    : ""}
                  . Already-scanned passes remain valid until polls close.
                </span>
              </div>
            )}
          </form>
        </div>
      )}

      {issuedBatch.length > 0 && (
        <div className="boto-surface rounded-2xl p-6 ring-1 ring-emerald-500/25 sm:p-7">
          {!batchSaved && (
            <div className="no-print mb-5 flex items-center gap-3 rounded-xl bg-amber-500/10 px-4 py-3 text-[13px] text-amber-900 dark:bg-amber-500/12 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Unsaved plaintext batch:</strong> Export CSV, download QR images, or print this sheet before leaving — plaintext keys are never stored in Firestore.
              </span>
            </div>
          )}

          <div className="no-print mb-6 flex flex-col justify-between gap-4 border-b border-zinc-200/60 pb-5 sm:flex-row sm:items-center dark:border-white/[0.06]">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                  Issued {issuedBatch.length} New Voter QR Pass{issuedBatch.length > 1 ? "es" : ""}
                </h3>
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                  Download each QR code as an image, save CSV, or print now — plaintext keys are only held in memory for this session.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={downloadAllQrImages}
                disabled={Boolean(exportingImages) || Boolean(downloadingKey)}
                className="boto-inset inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-200/80 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <ImageDown className="h-4 w-4" />
                {exportingImages
                  ? `Exporting ${exportingImages.done}/${exportingImages.total}...`
                  : issuedBatch.length === 1
                  ? "Download QR PNG"
                  : `Download All QR Images (${issuedBatch.length})`}
              </button>
              <button
                type="button"
                onClick={downloadIssuedCsv}
                className="boto-inset inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-4 w-4" /> Export Batch CSV
              </button>
              <button
                type="button"
                onClick={handlePrintBatch}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
              >
                <Printer className="h-4 w-4" /> Print QR Pass Sheet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2">
            {issuedBatch.map((item) => (
              <div
                key={item.plaintext_key}
                className="boto-inset flex items-center gap-4 rounded-2xl p-4 break-inside-avoid print:border print:border-zinc-300 print:bg-white"
              >
                <div
                  ref={(el) => {
                    if (el) qrContainerRefs.current.set(item.plaintext_key, el);
                    else qrContainerRefs.current.delete(item.plaintext_key);
                  }}
                  className="shrink-0 rounded-xl bg-white p-2.5 shadow-2xs print:border print:border-zinc-200"
                >
                  <QRCodeSVG value={item.qr_payload} size={88} level="M" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-600 dark:text-zinc-400 print:text-zinc-700">
                    {election.title}
                  </p>
                  <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                    {item.label_or_group}
                  </p>
                  <p className="mt-2 break-all font-mono text-sm font-bold text-zinc-950 tabular-nums dark:text-zinc-50 print:text-zinc-950">
                    {item.plaintext_key}
                  </p>
                  {item.expires_at && (
                    <p className="mt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 print:text-zinc-600">
                      Valid until {new Date(item.expires_at).toLocaleString()}
                    </p>
                  )}
                  <div className="no-print mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => copyText(item.plaintext_key)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedKey === item.plaintext_key ? "Copied" : "Copy Key"}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadSingleQrImage(item)}
                      disabled={downloadingKey === item.plaintext_key || Boolean(exportingImages)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 transition hover:text-emerald-900 disabled:opacity-50 dark:text-emerald-400 dark:hover:text-emerald-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {downloadingKey === item.plaintext_key ? "Saving..." : "Download PNG"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="no-print boto-surface rounded-2xl p-6 sm:p-7">
        <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <div className="boto-inset flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-700 dark:text-zinc-300">
              <KeyRound className="h-4 w-4" />
            </div>
            <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Voter Key Registry ({voterKeys.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search prefix, group, receipt..."
                className="h-10 w-full rounded-xl border border-zinc-300/90 pl-10 pr-3.5 text-sm focus:border-zinc-900 focus:outline-none sm:w-64 dark:border-white/[0.11] dark:focus:border-zinc-300"
              />
            </div>

            <div className="boto-inset flex flex-wrap gap-1 rounded-xl p-1">
              {(
                [
                  ["all", "All"],
                  ["unused", "Active"],
                  ["scanned", "Scanned"],
                  ["voted", "Voted"],
                  ["expired", expiredCount > 0 ? `Expired (${expiredCount})` : "Expired"],
                  ["revoked", "Revoked"],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "boto-pill-active"
                      : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200/70 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
                <th className="py-3 pr-5">Key Prefix</th>
                <th className="py-3 pr-5">Group / Precinct</th>
                <th className="py-3 pr-5">Status</th>
                <th className="py-3 pr-5">Expires</th>
                <th className="py-3 pr-5">Scanned / Voted</th>
                <th className="py-3 pr-5">Receipt</th>
                <th className="py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
              {filteredKeys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-zinc-400 dark:text-zinc-500">
                    No matching voter keys found.
                  </td>
                </tr>
              ) : (
                filteredKeys.map((k) => {
                  const expired = isVoterKeyExpired(k, election, nowMs);
                  const effectiveExpiry = k.expires_at ?? election.ends_at;
                  return (
                    <tr
                      key={k.id}
                      className="transition hover:bg-zinc-50/80 dark:hover:bg-white/[0.02]"
                    >
                      <td className="py-3.5 pr-5 font-mono text-[13px] font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
                        {maskVoterKey(k.key_prefix)}
                      </td>
                      <td className="py-3.5 pr-5 text-sm text-zinc-700 dark:text-zinc-300">
                        {k.label_or_group}
                      </td>
                      <td className="py-3.5 pr-5">
                        <StatusBadge status={k.status} expired={expired} />
                      </td>
                      <td className="py-3.5 pr-5 text-[13px] text-zinc-500 dark:text-zinc-400">
                        {k.status === "voted" ? (
                          <span className="text-zinc-400 dark:text-zinc-500">Redeemed</span>
                        ) : k.status === "revoked" ? (
                          <span className="text-zinc-400 dark:text-zinc-500">—</span>
                        ) : k.status === "scanned" ? (
                          <div>
                            <div className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              Valid until close
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                              {new Date(election.ends_at).toLocaleString()}
                            </div>
                          </div>
                        ) : expired ? (
                          <div>
                            <div className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                              Expired
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                              {new Date(effectiveExpiry).toLocaleString()}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-mono text-xs font-semibold text-zinc-800 tabular-nums dark:text-zinc-200">
                              {formatRemainingDuration(effectiveExpiry, nowMs)}
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                              {new Date(effectiveExpiry).toLocaleString()}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 pr-5 text-[13px] text-zinc-500 dark:text-zinc-400">
                        {k.voted_at
                          ? `Voted ${new Date(k.voted_at).toLocaleString()}`
                          : k.scanned_at
                          ? `Scanned ${new Date(k.scanned_at).toLocaleString()}`
                          : "—"}
                      </td>
                      <td className="py-3.5 pr-5 font-mono text-[13px] text-zinc-600 tabular-nums dark:text-zinc-400">
                        {k.receipt_code ?? k.revoked_reason ?? "—"}
                      </td>
                      <td className="py-3.5 text-right">
                        {isLocked ? (
                          <span className="text-xs text-zinc-400 dark:text-zinc-500">Locked</span>
                        ) : k.status !== "voted" && k.status !== "revoked" ? (
                          <button
                            onClick={() => openRevokeModal(k)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/15"
                          >
                            <Ban className="h-3.5 w-3.5" /> Revoke
                          </button>
                        ) : (
                          <span className="text-xs text-zinc-400 dark:text-zinc-600">Locked</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Accessible Revoke Confirmation Modal (replaces native window.prompt) */}
      {revokeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-key-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !revoking) {
              setRevokeTarget(null);
            }
          }}
        >
          <div className="boto-surface flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200/60 px-5 py-4 sm:px-7 sm:py-5 dark:border-white/[0.06]">
              <div className="flex items-center gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:text-red-400">
                  <Ban className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="revoke-key-title"
                    className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50"
                  >
                    Revoke Voter Key
                  </h2>
                  <p className="mt-0.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    {maskVoterKey(revokeTarget.key_prefix)} · {revokeTarget.label_or_group}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!revoking) setRevokeTarget(null);
                }}
                disabled={revoking}
                className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
                aria-label="Close revoke dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmRevoke} className="space-y-5 overflow-y-auto p-5 sm:p-7">
              <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                Revoking this QR pass immediately prevents it from being scanned or used to cast a ballot. This action is permanent and logged in the election audit trail.
              </p>

              <div>
                <label
                  htmlFor="revoke-key-reason"
                  className="mb-2 block text-[13px] font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Revocation Reason
                </label>
                <input
                  id="revoke-key-reason"
                  type="text"
                  required
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  disabled={revoking}
                  placeholder="e.g., Issued in error / replaced"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm text-zinc-950 focus:border-red-600 focus:outline-none disabled:opacity-50 dark:border-white/[0.11] dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setRevokeTarget(null)}
                  disabled={revoking}
                  className="boto-inset h-10 rounded-xl px-4 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-200/80 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revoking}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                >
                  <Ban className="h-4 w-4" />
                  {revoking ? "Revoking..." : "Confirm Revoke"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const StatusBadge: React.FC<{ status: VoterKeyStatus; expired: boolean }> = ({
  status,
  expired,
}) => {
  if (expired) {
    return (
      <span className="inline-block rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300">
        Expired
      </span>
    );
  }
  const styles: Record<VoterKeyStatus, string> = {
    unused: "boto-inset text-zinc-700 dark:text-zinc-300",
    scanned: "bg-sky-500/12 text-sky-800 dark:text-sky-300",
    voted: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    revoked: "bg-red-500/12 text-red-700 dark:text-red-300",
  };
  const label = status === "unused" ? "Active" : status;
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold capitalize ${styles[status]}`}
    >
      {label}
    </span>
  );
};
