"use client";

import { apiFetch } from "@/lib/api-auth";
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Download,
  Eye,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { FloatingPrintPreviewModal } from "@/components/print-preview-modal";
import { buildGenericPreviewWhatsAppContext } from "@/lib/whatsapp-draft";

export interface FeeLedgerRowView {
  id: number;
  feeNumber: string;
  transactionDate: string;
  bookingId: number | null;
  bookingReference: string;
  paymentNumber: string;
  direction: string;
  feeBearer: string;
  feeCategory: string;
  settlementModel: string;
  currency: string;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  fxRate: number;
  idrAmount: number;
  coaCode: string;
  coaName: string;
  journalNumber: string;
  evidenceRef: string;
  clientAuthRef: string;
  status: string;
  notes: string;
}

export interface FeeLedgerBookingOption {
  id: number;
  reference: string;
  description: string;
  clientCurrency?: string;
  clientContractRate?: string | number | null;
  status?: string;
}

interface FeeEvidenceDetail {
  id: number;
  feeNumber: string;
  evidenceRef: string;
  evidenceFileName?: string | null;
  hasFile: boolean;
  evidenceFileData?: string | null;
  feeBearer: string;
  clientAuthRef?: string | null;
}

function fmtAmt(v: number, currency: string) {
  return `${currency} ${Number(v || 0).toLocaleString("en-US", {
    minimumFractionDigits: currency === "IDR" ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function FeeLedgerPanel({
  bookings,
  userUid,
  userEmail,
  companyName,
  onToast,
  onRefreshWorkspace,
}: {
  bookings: FeeLedgerBookingOption[];
  userUid?: string | null;
  userEmail?: string | null;
  companyName?: string;
  onToast?: (message: string) => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}) {
  const [rows, setRows] = useState<FeeLedgerRowView[]>([]);
  const [totals, setTotals] = useState<{
    count: number;
    postedIdr: number;
    companyIdr: number;
    companyBankIdr?: number;
    companyRemittanceIdr?: number;
    vendorIdr: number;
    clientIdr: number;
  }>({
    count: 0,
    postedIdr: 0,
    companyIdr: 0,
    companyBankIdr: 0,
    companyRemittanceIdr: 0,
    vendorIdr: 0,
    clientIdr: 0,
  });
  const [loading, setLoading] = useState(true);
  const [bearerFilter, setBearerFilter] = useState<"ALL" | "COMPANY" | "VENDOR" | "CLIENT">("ALL");
  const [currencyFilter, setCurrencyFilter] = useState<"ALL" | "IDR" | "USD" | "SAR">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "POSTED" | "REVERSED">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Evidence preview modal state
  const [evidenceDetail, setEvidenceDetail] = useState<FeeEvidenceDetail | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);

  // Client Fee Authorization modal state
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authBookingId, setAuthBookingId] = useState<string>("");
  const [authCurrency, setAuthCurrency] = useState<"IDR" | "USD" | "SAR">("SAR");
  const [authAmount, setAuthAmount] = useState<string>("");
  const [authRate, setAuthRate] = useState<string>("4650");
  const [authDescription, setAuthDescription] = useState<string>("Biaya Administrasi Transfer Terotorisasi Kontrak");
  const [authRef, setAuthRef] = useState<string>("");
  const [authEvidenceRef, setAuthEvidenceRef] = useState<string>("");
  const [authFileName, setAuthFileName] = useState<string>("");
  const [authFileData, setAuthFileData] = useState<string>("");
  const [authIdempotencyKey, setAuthIdempotencyKey] = useState<string>("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string>("");

  const activeBookings = useMemo(
    () =>
      bookings.filter(
        (b) => !["CANCEL", "CANCELLED", "VOID"].includes(String(b.status || "").toUpperCase())
      ),
    [bookings]
  );

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (bearerFilter !== "ALL") params.set("feeBearer", bearerFilter);
      if (currencyFilter !== "ALL") params.set("currency", currencyFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      const res = await apiFetch(`/api/fees/ledger?${params.toString()}`);
      if (!res.ok) throw new Error("Gagal memuat Administrative Fee Ledger.");
      const data = await res.json();
      setRows(Array.isArray(data.rows) ? data.rows : []);
      if (data.totals) setTotals(data.totals);
    } catch (err) {
      if (onToast) onToast(err instanceof Error ? err.message : "Gagal memuat data.");
    } finally {
      setLoading(false);
    }
  }, [bearerFilter, currencyFilter, statusFilter, searchQuery, onToast]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const openEvidenceViewer = async (feeId: number) => {
    setEvidenceLoading(true);
    try {
      const res = await apiFetch(`/api/fees/${feeId}/evidence`);
      if (!res.ok) throw new Error("Gagal memuat bukti biaya admin.");
      const data = (await res.json()) as FeeEvidenceDetail;
      setEvidenceDetail(data);
    } catch (err) {
      if (onToast) onToast(err instanceof Error ? err.message : "Bukti tidak tersedia.");
    } finally {
      setEvidenceLoading(false);
    }
  };

  const openAuthModal = () => {
    const firstBk = activeBookings[0];
    setAuthBookingId(firstBk ? String(firstBk.id) : "");
    const defaultCcy = (firstBk?.clientCurrency || "SAR").toUpperCase();
    const ccy = defaultCcy === "USD" || defaultCcy === "IDR" ? defaultCcy : "SAR";
    setAuthCurrency(ccy);
    setAuthRate(
      ccy === "IDR"
        ? "1"
        : String(Number(firstBk?.clientContractRate) || (ccy === "USD" ? 16200 : 4650))
    );
    setAuthAmount("");
    setAuthDescription("Biaya Administrasi Transfer Terotorisasi Kontrak");
    setAuthRef("");
    setAuthEvidenceRef("");
    setAuthFileName("");
    setAuthFileData("");
    setAuthIdempotencyKey(`client-fee-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setAuthError("");
    setShowAuthModal(true);
  };

  const handleEvidenceFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setAuthError("Lampiran bukti maksimal 2 MB.");
      return;
    }
    const allowed = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
      setAuthError("Lampiran bukti harus PDF, PNG, JPG, atau WEBP.");
      return;
    }
    setAuthError("");
    setAuthFileName(file.name);
    if (!authEvidenceRef.trim()) {
      setAuthEvidenceRef(file.name);
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setAuthFileData(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitClientFeeAuth = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const amt = Number(authAmount);
    const rate = authCurrency === "IDR" ? 1 : Number(authRate);
    if (!authBookingId || !Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0) {
      setAuthError("Pilih booking, nominal positif, dan kurs IDR yang valid.");
      return;
    }
    if (!authRef.trim()) {
      setAuthError("Nomor Otorisasi Kontraktual Client wajib diisi.");
      return;
    }
    if (!authEvidenceRef.trim()) {
      setAuthError("Referensi atau lampiran bukti pendukung wajib diisi.");
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await apiFetch("/api/fees/authorize-client-charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: Number(authBookingId),
          feeCurrency: authCurrency,
          feeAmount: amt,
          rateToIdr: rate,
          description: authDescription.trim(),
          authorizationRef: authRef.trim(),
          evidenceRef: authEvidenceRef.trim(),
          evidenceFileName: authFileName || undefined,
          evidenceFileData: authFileData || undefined,
          authorizedByUid: userUid || userEmail || "finance-manager",
          actorEmail: userEmail || undefined,
          idempotencyKey: authIdempotencyKey,
          sourceTrigger: "EXPLICIT_CLIENT_CONTRACT_CHARGE",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || "Gagal mengotorisasi biaya admin Client.");
      }
      setShowAuthModal(false);
      if (onToast) onToast("Biaya admin Client berhasil diotorisasi dan dijurnal ke COA 4310.");
      await loadLedger();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Gagal menyimpan otorisasi.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const exportXlsxUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (bearerFilter !== "ALL") params.set("feeBearer", bearerFilter);
    if (currencyFilter !== "ALL") params.set("currency", currencyFilter);
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    return `/api/fees/ledger/export.xlsx?${params.toString()}`;
  }, [bearerFilter, currencyFilter, statusFilter, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#002B8F]">Administrative Fee Ledger</h2>
          <p className="text-xs text-slate-600">
            Buku besar internal seluruh biaya admin transfer &amp; remitansi across COMPANY, VENDOR, dan CLIENT (dengan bukti &amp; jurnal GL).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAuthModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0D47C9] transition"
          >
            <Plus size={14} /> Otorisasi Biaya Admin Client
          </button>
          <a
            href={exportXlsxUrl}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition"
          >
            <FileSpreadsheet size={14} /> Download Excel (.xlsx)
          </a>
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#002B8F] hover:bg-slate-50 transition"
          >
            <Printer size={14} /> Print / PDF
          </button>
        </div>
      </div>

      {/* KPI Strip (No Pills, No border-l-4, Clean Hairline Borders, Tabular Nums) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-medium text-slate-500">Total Posted Admin Fees (IDR)</div>
          <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
            IDR {totals.postedIdr.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">{totals.count} entri terdata</div>
        </div>
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-medium text-slate-500">Company Expense (COA 5910/5920)</div>
          <div className="mt-1 font-mono text-base font-bold text-[#002B8F] tabular-nums whitespace-nowrap">
            IDR {totals.companyIdr.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            <span className="block sm:inline">5910: IDR {(totals.companyBankIdr ?? totals.companyIdr).toLocaleString("en-US")}</span>
            <span className="hidden sm:inline"> · </span>
            <span className="block sm:inline">5920: IDR {(totals.companyRemittanceIdr ?? 0).toLocaleString("en-US")}</span>
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-medium text-slate-500">Vendor Deducted (Settlement)</div>
          <div className="mt-1 font-mono text-base font-bold text-amber-800 tabular-nums whitespace-nowrap">
            IDR {totals.vendorIdr.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Potongan transfer vendor</div>
        </div>
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="text-xs font-medium text-slate-500">Client Authorized (COA 4310)</div>
          <div className="mt-1 font-mono text-base font-bold text-emerald-700 tabular-nums whitespace-nowrap">
            IDR {totals.clientIdr.toLocaleString("en-US")}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Terotorisasi kontrak client</div>
        </div>
      </div>

      {/* Interactive Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5">
            {(["ALL", "COMPANY", "VENDOR", "CLIENT"] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBearerFilter(b)}
                className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                  bearerFilter === b
                    ? "bg-[#002B8F] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {b === "ALL" ? "Semua Bearer" : b}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5">
            {(["ALL", "IDR", "USD", "SAR"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrencyFilter(c)}
                className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                  currencyFilter === c
                    ? "bg-[#002B8F] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {c === "ALL" ? "Semua Valuta" : c}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "ALL" | "POSTED" | "REVERSED")}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="POSTED">POSTED</option>
            <option value="REVERSED">REVERSED</option>
          </select>
        </div>

        <div className="flex items-center gap-2 min-w-[220px] flex-1 max-w-sm">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari Fee #, Booking, Journal, Bukti..."
              className="w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadLedger()}
            className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
            title="Muat ulang buku besar biaya"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <th className="whitespace-nowrap px-3 py-2.5">Fee # &amp; Tanggal</th>
              <th className="whitespace-nowrap px-3 py-2.5">Booking &amp; Pembayaran</th>
              <th className="whitespace-nowrap px-3 py-2.5">Bearer / Model</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Gross</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Admin Fee</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Net</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right">Kurs &amp; Setara IDR</th>
              <th className="whitespace-nowrap px-3 py-2.5">Klasifikasi COA &amp; Jurnal</th>
              <th className="whitespace-nowrap px-3 py-2.5">Bukti &amp; Otorisasi</th>
              <th className="whitespace-nowrap px-3 py-2.5 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={10} className="py-10 text-center text-slate-500">
                  Memuat buku besar biaya administrasi...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-10 text-center text-slate-500">
                  Belum ada catatan biaya admin untuk filter yang dipilih.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5 align-top whitespace-nowrap">
                    <div className="font-mono font-semibold text-slate-900">{r.feeNumber}</div>
                    <div className="font-mono text-[11px] text-slate-500">{r.transactionDate}</div>
                  </td>
                  <td className="px-3 py-2.5 align-top whitespace-nowrap">
                    <div className="font-mono font-semibold text-[#002B8F]">{r.bookingReference}</div>
                    <div className="font-mono text-[11px] text-slate-600">
                      {r.paymentNumber} · {r.direction}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold text-slate-900 whitespace-nowrap">{r.feeBearer}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.feeCategory}
                      {r.settlementModel && r.settlementModel !== "-" ? ` · ${r.settlementModel}` : ""}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                    {fmtAmt(r.grossAmount, r.currency)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-right font-mono font-semibold tabular-nums whitespace-nowrap text-amber-800">
                    {fmtAmt(r.feeAmount, r.currency)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                    {fmtAmt(r.netAmount, r.currency)}
                  </td>
                  <td className="px-3 py-2.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-900">
                      IDR {r.idrAmount.toLocaleString("en-US")}
                    </div>
                    {r.currency !== "IDR" && (
                      <div className="text-[11px] text-slate-500">
                        @{r.fxRate.toLocaleString("en-US")}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="text-slate-800">
                      <span className="font-mono font-semibold">{r.coaCode}</span> · {r.coaName}
                    </div>
                    <div className="font-mono text-[11px] text-indigo-700">{r.journalNumber}</div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-slate-700 truncate max-w-[140px]">
                        {r.evidenceRef}
                      </span>
                      <button
                        type="button"
                        onClick={() => void openEvidenceViewer(r.id)}
                        disabled={evidenceLoading}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#002B8F] hover:bg-slate-50"
                        title="Lihat bukti transfer / otorisasi"
                      >
                        <Eye size={11} /> Lihat
                      </button>
                    </div>
                    {r.clientAuthRef && r.clientAuthRef !== "-" && (
                      <div className="text-[11px] text-emerald-700 font-mono mt-0.5">
                        Auth: {r.clientAuthRef}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top text-center">
                    <span
                      className={`text-[11px] font-semibold ${
                        r.status === "REVERSED" ? "text-rose-700" : "text-emerald-700"
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Evidence Viewer Modal */}
      {evidenceDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEvidenceDetail(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#002B8F]">
                  Bukti Biaya Admin · {evidenceDetail.feeNumber}
                </h3>
                <p className="text-xs text-slate-500 break-words">
                  Bearer: {evidenceDetail.feeBearer} · Ref Bukti: {evidenceDetail.evidenceRef}
                  {evidenceDetail.clientAuthRef ? ` · Auth: ${evidenceDetail.clientAuthRef}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvidenceDetail(null)}
                className="shrink-0 rounded-md border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {evidenceDetail.hasFile && evidenceDetail.evidenceFileData ? (
                evidenceDetail.evidenceFileData.startsWith("data:image/") ? (
                  <img
                    src={evidenceDetail.evidenceFileData}
                    alt={evidenceDetail.evidenceFileName || "Bukti Biaya Admin"}
                    className="max-h-[60dvh] w-full rounded-lg border border-slate-200 object-contain bg-slate-50"
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center">
                    <p className="text-xs font-medium text-slate-700 mb-3">
                      Dokumen PDF / File terlampir: {evidenceDetail.evidenceFileName || "evidence.pdf"}
                    </p>
                    <a
                      href={`/api/fees/${evidenceDetail.id}/evidence?download=1`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#002B8F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0D47C9]"
                    >
                      <Download size={14} /> Unduh Lampiran Bukti
                    </a>
                  </div>
                )
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  Referensi bukti tercatat: <strong className="font-mono text-slate-900">{evidenceDetail.evidenceRef}</strong> (tidak ada file biner yang diunggah).
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Client Fee Contractual Authorization Modal */}
      {showAuthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !authSubmitting) setShowAuthModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck size={17} className="shrink-0 text-[#002B8F]" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#002B8F]">
                    Otorisasi Biaya Admin Client (Terpisah dari Remitansi Vendor)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Menambahkan baris tagihan admin terotorisasi pada Client Invoice &amp; menjurnal ke COA 1110 / 4310.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                disabled={authSubmitting}
                className="shrink-0 rounded-md border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmitClientFeeAuth} className="flex min-h-0 flex-1 flex-col text-xs">
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
                {authError && (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                    {authError}
                  </div>
                )}

                <div className="space-y-2.5">
                  <label className="block font-semibold text-slate-700 mb-1">Booking Client</label>
                  <select
                    value={authBookingId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setAuthBookingId(id);
                      const bk = activeBookings.find((b) => String(b.id) === id);
                      if (bk) {
                        const c = (bk.clientCurrency || "SAR").toUpperCase();
                        const ccy = c === "USD" || c === "IDR" ? c : "SAR";
                        setAuthCurrency(ccy);
                        setAuthRate(
                          ccy === "IDR"
                            ? "1"
                            : String(Number(bk.clientContractRate) || (ccy === "USD" ? 16200 : 4650))
                        );
                      }
                    }}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900"
                    required
                  >
                    <option value="">-- Pilih Booking --</option>
                    {activeBookings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.reference} — {b.description}
                      </option>
                    ))}
                  </select>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="min-w-0">
                    <label className="block font-semibold text-slate-700 mb-1">Mata Uang</label>
                    <select
                      value={authCurrency}
                      onChange={(e) => {
                        const c = e.target.value as "IDR" | "USD" | "SAR";
                        setAuthCurrency(c);
                        setAuthRate(c === "IDR" ? "1" : c === "USD" ? "16200" : "4650");
                      }}
                      className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                    >
                      <option value="IDR">IDR</option>
                      <option value="USD">USD</option>
                      <option value="SAR">SAR</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="block font-semibold text-slate-700 mb-1">Nominal Biaya</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={authAmount}
                      onChange={(e) => setAuthAmount(e.target.value)}
                      placeholder="e.g. 25"
                      className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2.5 font-mono tabular-nums text-right text-xs text-slate-900"
                      required
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block font-semibold text-slate-700 mb-1">Kurs ke IDR</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      disabled={authCurrency === "IDR"}
                      value={authCurrency === "IDR" ? "1" : authRate}
                      onChange={(e) => setAuthRate(e.target.value)}
                      className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2.5 font-mono tabular-nums text-right text-xs text-slate-900 disabled:bg-slate-100"
                      required
                    />
                  </div>
                </div>

                </div>

                <div className="space-y-2.5 border-t border-slate-100 pt-4">
                  <div className="min-w-0">
                    <label className="block font-semibold text-slate-700 mb-1">
                      No. Otorisasi Kontraktual Client (Wajib)
                    </label>
                  <input
                    type="text"
                    value={authRef}
                    onChange={(e) => setAuthRef(e.target.value)}
                    placeholder="Contoh: ADD-FEE-2026-001 / Persetujuan Addendum Client"
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900"
                    required
                  />
                </div>

                <div className="min-w-0">
                  <label className="block font-semibold text-slate-700 mb-1">Deskripsi Baris Tagihan Invoice</label>
                  <input
                    type="text"
                    value={authDescription}
                    onChange={(e) => setAuthDescription(e.target.value)}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-3 text-xs text-slate-900"
                    required
                  />
                </div>

                <div className="min-w-0">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Referensi Bukti &amp; Lampiran (Wajib)
                  </label>
                  <input
                    type="text"
                    value={authEvidenceRef}
                    onChange={(e) => setAuthEvidenceRef(e.target.value)}
                    placeholder="No. Referensi Bank / Memo Otorisasi"
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 mb-2"
                    required
                  />
                  <input
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    onChange={handleEvidenceFileChange}
                    className="block w-full text-[11px] text-slate-600 file:mr-2 file:rounded file:border file:border-slate-300 file:bg-slate-50 file:px-2.5 file:py-1 file:text-xs file:font-medium"
                  />
                </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 rounded-b-xl">
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  disabled={authSubmitting}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="rounded-md bg-[#002B8F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D47C9] disabled:opacity-50"
                >
                  {authSubmitting ? "Memproses..." : "Setujui & Posting ke Invoice + GL"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print / PDF Preview Modal */}
      {showPrintModal && (
        <FloatingPrintPreviewModal
          title="Administrative Fee Ledger"
          subtitle={`${rows.length} entri · Total IDR ${totals.postedIdr.toLocaleString("en-US")}`}
          badgeText="Internal Audit Ledger"
          defaultFilename={`Fee-Ledger-${new Date().toISOString().slice(0, 10)}`}
          initialFormat="pdf"
          initialOrientation="landscape"
          onExportXls={async (filename) => {
            try {
              const res = await apiFetch(exportXlsxUrl);
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err?.error || "Gagal mengekspor Administrative Fee Ledger (.xlsx).");
              }
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `${(filename || "Fee-Ledger").replace(/[^\w.-]+/g, "-")}.xlsx`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              onToast?.("File Excel Administrative Fee Ledger berhasil diunduh.");
            } catch (err) {
              onToast?.(
                err instanceof Error ? err.message : "Gagal mengekspor Administrative Fee Ledger (.xlsx)."
              );
            }
          }}
          onClose={() => setShowPrintModal(false)}
          whatsappDraft={() =>
            buildGenericPreviewWhatsAppContext({
              docType: "FEE_LEDGER",
              title: "Administrative Fee Ledger",
              badgeText: "Internal Audit Ledger",
              filename: `Fee-Ledger-${new Date().toISOString().slice(0, 10)}`,
              companyName: companyName || "TAMIMA",
              audience: "INTERNAL",
              summaryLines: [
                { label: "Total Entri", value: `${rows.length} transaksi` },
                { label: "Total Posted (IDR)", value: `Rp ${Math.round(totals.postedIdr).toLocaleString("id-ID")}` },
                { label: "Company (5910/5920)", value: `Rp ${Math.round(totals.companyIdr).toLocaleString("id-ID")}` },
                { label: "Vendor Deducted", value: `Rp ${Math.round(totals.vendorIdr).toLocaleString("id-ID")}` },
                { label: "Client Authorized", value: `Rp ${Math.round(totals.clientIdr).toLocaleString("id-ID")}` },
                { label: "Filter", value: `${bearerFilter} · ${currencyFilter} · ${statusFilter}` },
              ],
            })
          }
          renderDocument={() => (
            <div className="p-4 text-[10px] text-slate-800 bg-white">
              <div className="border-b-2 border-[#002B8F] pb-2 mb-3 flex justify-between items-end">
                <div>
                  <h1 className="text-base font-bold text-[#002B8F] m-0">
                    {companyName || "TAMIMA HAJJ & UMRAH SERVICE"}
                  </h1>
                  <div className="text-xs font-semibold text-slate-600">
                    INTERNAL ADMINISTRATIVE FEE LEDGER (ALL BEARERS)
                  </div>
                </div>
                <div className="text-right font-mono text-[10px] text-slate-500">
                  Filter: {bearerFilter} · {currencyFilter} · {statusFilter}
                </div>
              </div>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[9px] font-bold text-slate-700">
                    <th className="p-1.5">Fee #</th>
                    <th className="p-1.5">Tanggal</th>
                    <th className="p-1.5">Booking</th>
                    <th className="p-1.5">Payment</th>
                    <th className="p-1.5">Bearer</th>
                    <th className="p-1.5 text-right">Gross</th>
                    <th className="p-1.5 text-right">Admin Fee</th>
                    <th className="p-1.5 text-right">Net</th>
                    <th className="p-1.5 text-right">Kurs</th>
                    <th className="p-1.5 text-right">Setara IDR</th>
                    <th className="p-1.5">COA</th>
                    <th className="p-1.5">Journal</th>
                    <th className="p-1.5">Bukti</th>
                    <th className="p-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums text-[9px]">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="p-1.5 font-bold">{r.feeNumber}</td>
                      <td className="p-1.5">{r.transactionDate}</td>
                      <td className="p-1.5">{r.bookingReference}</td>
                      <td className="p-1.5">{r.paymentNumber}</td>
                      <td className="p-1.5 font-sans font-semibold">{r.feeBearer}</td>
                      <td className="p-1.5 text-right">{fmtAmt(r.grossAmount, r.currency)}</td>
                      <td className="p-1.5 text-right font-bold">{fmtAmt(r.feeAmount, r.currency)}</td>
                      <td className="p-1.5 text-right">{fmtAmt(r.netAmount, r.currency)}</td>
                      <td className="p-1.5 text-right">{Number(r.fxRate || 1).toLocaleString("en-US", { minimumFractionDigits: r.currency === "IDR" ? 0 : 2, maximumFractionDigits: 4 })}</td>
                      <td className="p-1.5 text-right font-bold">IDR {r.idrAmount.toLocaleString("en-US")}</td>
                      <td className="p-1.5 font-sans">{r.coaCode} · {r.coaName}</td>
                      <td className="p-1.5">{r.journalNumber}</td>
                      <td className="p-1.5">{r.evidenceRef}</td>
                      <td className="p-1.5 font-sans">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        />
      )}
    </div>
  );
}
