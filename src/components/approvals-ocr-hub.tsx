"use client";

import React, { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSearch,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Send,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import type {
  ApprovalAuditEntry,
  ApprovalRequestType,
  DocumentClass,
  DuplicateMatch,
  ExtractedOcrFields,
  ValidationIssue,
} from "@/lib/approvals-ocr";

interface ApprovalsOcrHubProps {
  currentUserRole?: string | null;
  onNavigate?: (path: string) => void;
  onToast: (msg: string) => void;
}

interface ApprovalItem {
  id: number;
  requestCode: string;
  requestType: ApprovalRequestType;
  entityType: string;
  entityId: number | null;
  referenceLabel: string | null;
  amountIdr: number;
  currency: string;
  title: string;
  summary: string;
  sourceOrigin: string;
  ocrIntakeId: number | null;
  requiredRole: string;
  status: string;
  requestedByEmail: string | null;
  requestedAt: string;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  auditTrail: ApprovalAuditEntry[];
}

interface OcrIntakeItem {
  id: number;
  intakeCode: string;
  fileSha256: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  documentClass: DocumentClass;
  classificationConfidence: number;
  ocrEngine: string;
  meanConfidence: number | null;
  rawText: string;
  qrPayloads: string[];
  extractedFields: ExtractedOcrFields;
  correctedFields: ExtractedOcrFields | null;
  validationIssues: ValidationIssue[];
  duplicateMatches: DuplicateMatch[];
  reviewStatus: string;
  reviewedByEmail: string | null;
  approvalRequestId: number | null;
  uploadedByEmail: string | null;
  createdAt: string;
}

const TYPE_LABELS: Record<string, string> = {
  INVOICE_APPROVAL: "Invoice",
  PAYMENT_APPROVAL: "Payment",
  REFUND_APPROVAL: "Refund",
  VENDOR_SETTLEMENT_APPROVAL: "Vendor Settlement",
  JOURNAL_APPROVAL: "Journal",
  MASTER_DATA_CHANGE_APPROVAL: "Master Data",
};

function fmtIdr(val: number): string {
  return `IDR ${Math.round(Number(val) || 0).toLocaleString("id-ID")}`;
}

const APPROVAL_SOURCE_ROUTE: Record<string, { path: string; label: string }> = {
  INVOICE_APPROVAL: { path: "/invoice", label: "Invoice" },
  PAYMENT_APPROVAL: { path: "/payment", label: "Cash Desk" },
  REFUND_APPROVAL: { path: "/payment/pay-out", label: "Pay Out" },
  VENDOR_SETTLEMENT_APPROVAL: { path: "/remittance", label: "Remittance" },
  JOURNAL_APPROVAL: { path: "/payment/accounting", label: "GL / Journals" },
  MASTER_DATA_CHANGE_APPROVAL: { path: "/partners", label: "Partners" },
};

export function ApprovalsOcrHub({ currentUserRole, onNavigate, onToast }: ApprovalsOcrHubProps) {
  const canDecide = currentUserRole === "admin" || currentUserRole === "finance";
  const [tab, setTab] = useState<"approvals" | "ocr" | "assistant">("approvals");

  // Approval state
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [approvalSummary, setApprovalSummary] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [loadingApprovals, setLoadingApprovals] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newReq, setNewReq] = useState({
    requestType: "INVOICE_APPROVAL" as ApprovalRequestType,
    title: "",
    referenceLabel: "",
    amountIdr: "",
    currency: "IDR",
    summary: "",
  });
  const [decisionNote, setDecisionNote] = useState("");
  const [selectedAudit, setSelectedAudit] = useState<ApprovalItem | null>(null);

  // OCR state
  const [intakes, setIntakes] = useState<OcrIntakeItem[]>([]);
  const [selectedIntakeId, setSelectedIntakeId] = useState<number | null>(null);
  const [hintClass, setHintClass] = useState<string>("AUTO");
  const [scanning, setScanning] = useState(false);
  const [editClass, setEditClass] = useState<DocumentClass>("UNKNOWN");
  const [editFields, setEditFields] = useState<ExtractedOcrFields>({});
  const [savingReview, setSavingReview] = useState(false);

  // AI Finance Assistant state
  const [question, setQuestion] = useState("");
  const [aiMessages, setAiMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [askingAi, setAskingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const loadApprovals = useCallback(async () => {
    setLoadingApprovals(true);
    try {
      const qs = new URLSearchParams({ status: statusFilter, type: typeFilter });
      const res = await apiFetch(`/api/approvals?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load approvals");
      setApprovals(json.requests || []);
      if (json.summary) setApprovalSummary(json.summary);
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Failed to load approvals.");
    } finally {
      setLoadingApprovals(false);
    }
  }, [statusFilter, typeFilter, onToast]);

  const loadIntakes = useCallback(async () => {
    try {
      const res = await apiFetch("/api/approvals/ocr/intakes");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load OCR queue");
      const list = (json.intakes || []) as OcrIntakeItem[];
      setIntakes(list);
      if (list.length > 0 && selectedIntakeId == null) {
        setSelectedIntakeId(list[0].id);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Failed to load OCR queue.");
    }
  }, [onToast, selectedIntakeId]);

  useEffect(() => {
    void loadApprovals();
    void loadIntakes();
  }, [loadApprovals, loadIntakes]);

  const selectedIntake = intakes.find((i) => i.id === selectedIntakeId) || null;
  useEffect(() => {
    if (selectedIntake) {
      setEditClass(selectedIntake.documentClass);
      setEditFields(selectedIntake.correctedFields || selectedIntake.extractedFields || {});
    }
  }, [selectedIntake]);

  const handleCreateApproval = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newReq,
          amountIdr: Number(newReq.amountIdr || 0),
          sourceOrigin: "MANUAL",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Create failed");
      onToast(`Created approval request ${json.request.requestCode}`);
      setShowCreate(false);
      setNewReq({ requestType: "INVOICE_APPROVAL", title: "", referenceLabel: "", amountIdr: "", currency: "IDR", summary: "" });
      await loadApprovals();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to create request.");
    }
  };

  const handleDecision = async (item: ApprovalItem, action: "APPROVE" | "REJECT") => {
    if (action === "REJECT" && !decisionNote.trim()) {
      onToast("Enter a rejection reason in the note box first.");
      return;
    }
    try {
      const res = await apiFetch(`/api/approvals/${item.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, decisionNote: decisionNote.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Decision failed");
      onToast(json.effectApplied || `${item.requestCode} marked ${json.request.status}`);
      setDecisionNote("");
      await loadApprovals();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Decision failed.");
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setScanning(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch("/api/approvals/ocr/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          fileDataBase64: base64,
          documentClassHint: hintClass === "AUTO" ? undefined : hintClass,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "OCR scan failed.");
      onToast(`Scanned ${json.intake.intakeCode} (${json.intake.documentClass}) — ready for human review.`);
      await loadIntakes();
      setSelectedIntakeId(json.intake.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "OCR scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const handleSaveReview = async (markVerified: boolean) => {
    if (!selectedIntake) return;
    setSavingReview(true);
    try {
      const res = await apiFetch(`/api/approvals/ocr/intakes/${selectedIntake.id}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentClass: editClass,
          correctedFields: editFields,
          markVerified,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Review save failed.");
      onToast(markVerified ? `${selectedIntake.intakeCode} verified by human reviewer.` : "Draft corrections saved.");
      await loadIntakes();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not save review.");
    } finally {
      setSavingReview(false);
    }
  };

  const handleSubmitOcrForApproval = async () => {
    if (!selectedIntake) return;
    try {
      const res = await apiFetch(`/api/approvals/ocr/intakes/${selectedIntake.id}/submit-approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Submission failed.");
      onToast(`Submitted ${json.approval.requestCode} to Approval Queue.`);
      await Promise.all([loadIntakes(), loadApprovals()]);
      setTab("approvals");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not submit for approval.");
    }
  };

  const handleDownloadOriginal = async (item: OcrIntakeItem) => {
    try {
      const res = await apiFetch(`/api/approvals/ocr/intakes/${item.id}/original`);
      if (!res.ok) throw new Error("Download failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.originalFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not download original file.");
    }
  };

  const handleAskAi = async (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setAskingAi(true);
    setAiError(null);
    setAiMessages((prev) => [...prev, { role: "user", text: q }]);
    setQuestion("");
    try {
      const res = await apiFetch("/api/approvals/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Assistant request failed.");
      setAiMessages((prev) => [...prev, { role: "assistant", text: json.answer }]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Assistant unavailable.");
    } finally {
      setAskingAi(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-widest text-[#eb6c16]">
              <span>MANAGEMENT</span>
              <span>/</span>
              <span>GOVERNANCE &amp; AUTOMATION</span>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800 border border-emerald-200">
                <ShieldCheck size={10} /> Human-in-the-Loop
              </span>
            </div>
            <h1 className="mt-1 text-xl font-extrabold text-[#0f2547]">
              Centralized Approvals &amp; AI/OCR Desk
            </h1>
            <p className="text-xs text-slate-500">
              Role-based approvals across invoices, payments, refunds, vendor settlements, journals &amp; master data — paired with Tesseract OCR, QR scanning, duplicate detection &amp; read-only financial analysis.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("approvals")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === "approvals" ? "bg-[#0f2547] text-white shadow-sm" : "text-slate-700 hover:bg-white"}`}
            >
              <ClipboardCheck size={13} /> Approval Queue ({approvalSummary.pending})
            </button>
            <button
              type="button"
              onClick={() => setTab("ocr")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === "ocr" ? "bg-[#0f2547] text-white shadow-sm" : "text-slate-700 hover:bg-white"}`}
            >
              <ScanLine size={13} /> OCR &amp; QR Review ({intakes.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("assistant")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === "assistant" ? "bg-[#0f2547] text-white shadow-sm" : "text-slate-700 hover:bg-white"}`}
            >
              <Bot size={13} /> Finance Assistant
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: APPROVAL QUEUE */}
      {tab === "approvals" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-[#0f2547] bg-white p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Total Requests</div>
              <div className="text-lg font-extrabold text-[#0f2547]">{approvalSummary.total}</div>
            </div>
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-[#eb6c16] bg-white p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Pending Review</div>
              <div className="text-lg font-extrabold text-[#eb6c16]">{approvalSummary.pending}</div>
            </div>
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Approved</div>
              <div className="text-lg font-extrabold text-emerald-700">{approvalSummary.approved}</div>
            </div>
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-rose-600 bg-white p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Rejected</div>
              <div className="text-lg font-extrabold text-rose-700">{approvalSummary.rejected}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                <option value="ALL">All Workflows</option>
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              {canDecide && (
                <input
                  type="text"
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Decision / rejection note..."
                  className="h-8 w-56 rounded-lg border border-slate-300 px-2.5 text-xs"
                />
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowCreate((s) => !s)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#eb6c16] px-3 text-xs font-bold text-white hover:bg-[#d85f10]">
                <Plus size={13} /> New Request
              </button>
              <button type="button" onClick={() => void loadApprovals()} disabled={loadingApprovals} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-[#0f2547]">
                <RefreshCw size={12} className={loadingApprovals ? "animate-spin" : ""} /> Refresh
              </button>
            </div>
          </div>

          {showCreate && (
            <form onSubmit={handleCreateApproval} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
              <select value={newReq.requestType} onChange={(e) => setNewReq((p) => ({ ...p, requestType: e.target.value as ApprovalRequestType }))} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                {Object.entries(TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v} Approval</option>
                ))}
              </select>
              <input required value={newReq.title} onChange={(e) => setNewReq((p) => ({ ...p, title: e.target.value }))} placeholder="Request title *" className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs" />
              <input value={newReq.referenceLabel} onChange={(e) => setNewReq((p) => ({ ...p, referenceLabel: e.target.value }))} placeholder="Reference (Booking / Inv / Pay)" className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs" />
              <input type="number" step="0.01" min="0" value={newReq.amountIdr} onChange={(e) => setNewReq((p) => ({ ...p, amountIdr: e.target.value }))} placeholder="Amount (IDR)" className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs" />
              <input value={newReq.summary} onChange={(e) => setNewReq((p) => ({ ...p, summary: e.target.value }))} placeholder="Justification / notes" className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:col-span-2" />
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreate(false)} className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold">Cancel</button>
                <button type="submit" className="h-8 rounded-lg bg-[#0f2547] px-4 text-xs font-bold text-white">Submit Request</button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2">Code / Type</th>
                    <th className="px-3 py-2">Title &amp; Reference</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Role Req.</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3.5 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {approvals.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2">
                        <div className="font-mono font-bold text-[#0f2547]">{item.requestCode}</div>
                        <div className="text-[10px] text-slate-500">{TYPE_LABELS[item.requestType] || item.requestType}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-800">{item.title}</div>
                        <div className="text-[10px] text-slate-500">
                          {item.referenceLabel ? `Ref: ${item.referenceLabel} · ` : ""}
                          By {item.requestedByEmail || "user"}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                          {item.sourceOrigin}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{fmtIdr(item.amountIdr)}</td>
                      <td className="px-3 py-2 uppercase text-[10px] font-bold text-slate-600">{item.requiredRole}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          item.status === "APPROVED"
                            ? "bg-emerald-100 text-emerald-800"
                            : item.status === "REJECTED"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                        }`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {item.ocrIntakeId && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedIntakeId(item.ocrIntakeId);
                                setTab("ocr");
                              }}
                              className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-800 hover:bg-sky-100"
                            >
                              <ScanLine size={11} /> OCR
                            </button>
                          )}
                          {onNavigate && APPROVAL_SOURCE_ROUTE[item.requestType] && (
                            <button
                              type="button"
                              onClick={() => onNavigate(APPROVAL_SOURCE_ROUTE[item.requestType].path)}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-[#0f2547] hover:bg-slate-50"
                              title={`Open ${APPROVAL_SOURCE_ROUTE[item.requestType].label}`}
                            >
                              {APPROVAL_SOURCE_ROUTE[item.requestType].label}
                            </button>
                          )}
                          {item.status === "PENDING" && canDecide && (
                            <>
                              <button type="button" onClick={() => void handleDecision(item, "APPROVE")} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-800">
                                <CheckCircle2 size={11} /> Approve
                              </button>
                              <button type="button" onClick={() => void handleDecision(item, "REJECT")} className="inline-flex items-center gap-1 rounded bg-rose-700 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-800">
                                <XCircle size={11} /> Reject
                              </button>
                            </>
                          )}
                          <button type="button" onClick={() => setSelectedAudit(item)} className="rounded border border-slate-300 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100">
                            Audit ({item.auditTrail.length})
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {approvals.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No approval requests match the current filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {selectedAudit && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-[#0f2547]">Immutable Audit Trail — {selectedAudit.requestCode}</h4>
                <button type="button" onClick={() => setSelectedAudit(null)} className="text-xs font-bold text-slate-500 hover:text-slate-800">Close</button>
              </div>
              <div className="space-y-1.5">
                {selectedAudit.auditTrail.map((a, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px]">
                    <span><b className="text-[#0f2547]">{a.action}</b> · {a.note}</span>
                    <span className="font-mono text-[10px] text-slate-500">{a.actorEmail || a.actorUid} ({a.actorRole}) · {String(a.at).slice(0, 19).replace("T", " ")}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: OCR & QR REVIEW DESK */}
      {tab === "ocr" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0f2547]">Upload Document for OCR &amp; QR Extraction</h3>
              <p className="text-[11px] text-slate-500">Reuses TAMIMA Tesseract OCR &amp; jsQR engines. Original uploaded files are preserved immutably (SHA-256) and never auto-posted.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={hintClass} onChange={(e) => setHintClass(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold">
                <option value="AUTO">Auto-Classify</option>
                <option value="INVOICE">Invoice</option>
                <option value="RECEIPT">Receipt</option>
                <option value="PASSPORT">Passport</option>
                <option value="HHR_TICKET">HHR Ticket</option>
              </select>
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0f2547] px-3.5 text-xs font-bold text-white hover:bg-[#193561]">
                <Upload size={13} /> {scanning ? "Scanning OCR/QR..." : "Upload PDF / Image"}
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg"
                  className="hidden"
                  disabled={scanning}
                  onChange={(e) => {
                    void handleFileUpload(e.target.files?.[0] || null);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Queue List */}
            <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#0f2547]">Intake Queue ({intakes.length})</div>
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
                {intakes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedIntakeId(item.id)}
                    className={`w-full px-3.5 py-2.5 text-left transition hover:bg-slate-50 ${selectedIntakeId === item.id ? "bg-sky-50 border-l-4 border-l-[#eb6c16]" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#0f2547]">{item.intakeCode}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        item.reviewStatus === "HUMAN_VERIFIED"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.reviewStatus === "SUBMITTED_FOR_APPROVAL"
                            ? "bg-sky-100 text-sky-800"
                            : "bg-amber-100 text-amber-800"
                      }`}>
                        {item.reviewStatus}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-700">{item.originalFileName}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-500">
                      <span>{item.documentClass}</span>
                      <span>· {item.ocrEngine}</span>
                      {item.duplicateMatches.length > 0 && (
                        <span className="font-bold text-rose-700">· {item.duplicateMatches.length} dup!</span>
                      )}
                    </div>
                  </button>
                ))}
                {intakes.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-400">Upload a document above to begin OCR &amp; QR extraction.</div>
                )}
              </div>
            </div>

            {/* Review & Human Correction Panel */}
            <div className="lg:col-span-8 space-y-3">
              {selectedIntake ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <FileSearch size={15} className="text-[#eb6c16]" />
                        <span className="font-mono text-sm font-extrabold text-[#0f2547]">{selectedIntake.intakeCode}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{selectedIntake.ocrEngine}</span>
                        {selectedIntake.meanConfidence != null && (
                          <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            selectedIntake.meanConfidence >= 80
                              ? "bg-emerald-100 text-emerald-800"
                              : selectedIntake.meanConfidence >= 55
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                          }`}>
                            Conf: {selectedIntake.meanConfidence}%
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-mono text-[10px] text-slate-500">
                        SHA-256: {selectedIntake.fileSha256}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                        <span>Status: <b className="text-slate-700">{selectedIntake.reviewStatus}</b></span>
                        <span>· Original: <b className="text-slate-700">{selectedIntake.originalFileName}</b></span>
                        {selectedIntake.approvalRequestId && (
                          <button
                            type="button"
                            onClick={() => setTab("approvals")}
                            className="font-bold text-[#eb6c16] hover:underline"
                          >
                            View Approval Request #{selectedIntake.approvalRequestId}
                          </button>
                        )}
                      </div>
                    </div>
                    <button type="button" onClick={() => void handleDownloadOriginal(selectedIntake)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#0f2547] hover:bg-slate-50">
                      <Download size={12} /> Original File
                    </button>
                  </div>

                  {/* Duplicate & Validation Alerts */}
                  {selectedIntake.duplicateMatches.length > 0 && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                      <div className="flex items-center gap-1.5 font-bold mb-1"><AlertTriangle size={13} /> Duplicate Matches Detected</div>
                      {selectedIntake.duplicateMatches.map((d, idx) => (
                        <div key={idx} className="text-[11px]">• [{d.matchType}] {d.detail}</div>
                      ))}
                    </div>
                  )}
                  {selectedIntake.validationIssues.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <div className="font-bold mb-1">Data Validation Checks</div>
                      {selectedIntake.validationIssues.map((v, idx) => (
                        <div key={idx} className="text-[11px]">• <b>[{v.severity}]</b> {v.message}</div>
                      ))}
                    </div>
                  )}

                  {selectedIntake.qrPayloads.length > 0 && (
                    <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                      <div className="flex items-center gap-1.5 font-bold mb-1"><QrCode size={13} /> Decoded QR Payloads</div>
                      {selectedIntake.qrPayloads.map((q, i) => (
                        <div key={i} className="font-mono text-[10px] break-all">{q}</div>
                      ))}
                    </div>
                  )}

                  {/* Editable Human Correction Fields */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Document Class</label>
                      <select value={editClass} onChange={(e) => setEditClass(e.target.value as DocumentClass)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold">
                        <option value="INVOICE">INVOICE</option>
                        <option value="RECEIPT">RECEIPT</option>
                        <option value="PASSPORT">PASSPORT</option>
                        <option value="HHR_TICKET">HHR_TICKET</option>
                        <option value="UNKNOWN">UNKNOWN</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Reference / Number</label>
                      <input value={editFields.referenceNumber || ""} onChange={(e) => setEditFields((p) => ({ ...p, referenceNumber: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Currency</label>
                      <select value={editFields.currency || "IDR"} onChange={(e) => setEditFields((p) => ({ ...p, currency: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold">
                        <option value="IDR">IDR</option>
                        <option value="SAR">SAR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Amount</label>
                      <input type="number" step="0.01" value={editFields.amount ?? ""} onChange={(e) => setEditFields((p) => ({ ...p, amount: e.target.value === "" ? null : Number(e.target.value) }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Document Date</label>
                      <input type="date" value={editFields.documentDate || ""} onChange={(e) => setEditFields((p) => ({ ...p, documentDate: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Counterparty / Name</label>
                      <input value={editFields.counterpartyName || editFields.fullName || ""} onChange={(e) => setEditFields((p) => ({ ...p, counterpartyName: e.target.value, fullName: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs" />
                    </div>
                    {editClass === "PASSPORT" && (
                      <>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Passport Number</label>
                          <input value={editFields.passportNumber || ""} onChange={(e) => setEditFields((p) => ({ ...p, passportNumber: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs font-mono" />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Expiry Date</label>
                          <input type="date" value={editFields.expiryDate || ""} onChange={(e) => setEditFields((p) => ({ ...p, expiryDate: e.target.value }))} className="h-8 w-full rounded-lg border border-slate-300 px-2 text-xs" />
                        </div>
                      </>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Raw Extracted OCR Text (Read-only)</label>
                    <pre className="max-h-36 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[10px] text-slate-700 whitespace-pre-wrap">
                      {selectedIntake.rawText || "(No text layer / OCR output)"}
                    </pre>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <span className="text-[11px] text-slate-500">
                      {selectedIntake.reviewStatus !== "HUMAN_VERIFIED"
                        ? "Mark Human-Verified before submitting for financial approval (no auto-posting)."
                        : selectedIntake.duplicateMatches.length > 0
                          ? `Note: ${selectedIntake.duplicateMatches.length} duplicate match(es) detected — reviewer will see this warning.`
                          : "Ready to submit for role-based approval."}
                    </span>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button type="button" onClick={() => void handleSaveReview(false)} disabled={savingReview} className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-[#0f2547]">
                        Save Draft Corrections
                      </button>
                      <button type="button" onClick={() => void handleSaveReview(true)} disabled={savingReview} className="h-8 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800">
                        Mark Human-Verified
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSubmitOcrForApproval()}
                        disabled={selectedIntake.reviewStatus !== "HUMAN_VERIFIED"}
                        className="h-8 rounded-lg bg-[#eb6c16] px-3 text-xs font-bold text-white hover:bg-[#d85f10] disabled:opacity-40"
                      >
                        Submit for Approval
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-400">
                  Select an OCR document from the queue to inspect, correct, verify, or submit for approval.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FINANCE ANALYSIS ASSISTANT */}
      {tab === "assistant" && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#0f2547]">Read-Only Finance Analysis Assistant</h3>
              <p className="text-xs text-slate-500">Analyzes your live PostgreSQL KPIs, AR/AP aging, GL reconciliation, and pending approvals. Advisory only — cannot approve payments or post journals.</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] font-bold text-amber-800">
              <Lock size={11} /> No Auto-Authorization
            </span>
          </div>

          {!canDecide ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
              Finance Analysis Assistant is restricted to <b>admin</b> and <b>finance</b> roles.
            </div>
          ) : (
            <>
              <div className="space-y-2.5 max-h-96 overflow-y-auto">
                {aiMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl px-3.5 py-2.5 text-xs whitespace-pre-wrap ${
                      m.role === "user"
                        ? "ml-10 bg-[#0f2547] text-white"
                        : "mr-10 border border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    {m.text}
                  </div>
                ))}
                {aiMessages.length === 0 && (
                  <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-400">
                    Try asking: &ldquo;Ringkas laba kotor, piutang jatuh tempo, dan status rekonsiliasi GL tahun ini.&rdquo;
                  </div>
                )}
              </div>
              {aiError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {aiError}
                </div>
              )}
              <form onSubmit={handleAskAi} className="flex gap-2">
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about revenue, HPP, cashflow, AR/AP aging, FX, or GL reconciliation..."
                  className="h-10 flex-1 rounded-lg border border-slate-300 px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={askingAi || !question.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0f2547] px-4 text-xs font-bold text-white hover:bg-[#193561] disabled:opacity-50"
                >
                  <Send size={13} /> {askingAi ? "Analyzing..." : "Ask"}
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
