"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  convertPaymentToOriginCurrency,
  isBookingCancelled,
  resolveBookingOriginCurrency,
  resolveBookingOriginRate,
} from "@/lib/calc";

export interface CorrectionPaymentLike {
  id: number;
  number: string;
  direction: string;
  transactionDate: string;
  partyId: number;
  bookingId: number | null;
  description: string;
  currency: string;
  amount: string;
  actualRate: string;
  baseAmount: string;
  originCurrency?: string | null;
  originRate?: string | null;
  originAmount?: string | null;
  method: string;
  accountId: number;
  termin: number | null;
  approvalStatus: string;
  notes?: string | null;
}

export interface CorrectionBookingLike {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  vendorId: number | null;
  currency: string;
  clientCurrency: string;
  vendorCurrency: string;
  sell: string;
  hpp: string;
  serviceDetails?: string | null;
  invoiceDate: string;
  status: string;
}

interface PaymentCorrectionModalProps {
  payment: CorrectionPaymentLike;
  initialMode?: "void" | "reallocate";
  bookings: CorrectionBookingLike[];
  partyName: (id: number | null) => string;
  accountName: (id: number | null) => string;
  onClose: () => void;
  onCompleted: (message: string, targetBookingId?: number) => void;
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtMoney(val: number | string, cur = "IDR"): string {
  const num = Number(val || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  if (cur.toUpperCase() === "IDR") {
    return `${sign}Rp ${Math.round(abs).toLocaleString("id-ID")}`;
  }
  return `${sign}${cur.toUpperCase()} ${abs.toLocaleString("en-US", {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function PaymentCorrectionModal({
  payment,
  initialMode = "void",
  bookings,
  partyName,
  accountName,
  onClose,
  onCompleted,
}: PaymentCorrectionModalProps) {
  const [mode, setMode] = useState<"void" | "reallocate">(initialMode);
  const [reason, setReason] = useState("");
  const [correctionDate, setCorrectionDate] = useState(todayIso());
  const [targetBookingId, setTargetBookingId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const currentBooking = useMemo(
    () => bookings.find((b) => b.id === payment.bookingId) || null,
    [bookings, payment.bookingId]
  );

  const eligibleTargets = useMemo(
    () =>
      bookings.filter(
        (b) => b.id !== payment.bookingId && !isBookingCancelled(b) && b.status !== "Archived"
      ),
    [bookings, payment.bookingId]
  );

  const targetBooking = useMemo(
    () => eligibleTargets.find((b) => String(b.id) === targetBookingId) || null,
    [eligibleTargets, targetBookingId]
  );

  const dir = payment.direction === "out" ? "out" : "in";
  const targetPreview = useMemo(() => {
    if (!targetBooking) return null;
    const targetOriginCur = resolveBookingOriginCurrency(targetBooking, dir);
    const targetRate = resolveBookingOriginRate(targetBooking, dir);
    const targetBill = Number(dir === "in" ? targetBooking.sell : targetBooking.hpp) || 0;
    const conv = convertPaymentToOriginCurrency(
      payment,
      targetOriginCur,
      targetRate,
      targetBill
    );
    return {
      targetOriginCur,
      targetParty: partyName(dir === "in" ? targetBooking.clientId : targetBooking.vendorId),
      conv,
    };
  }, [targetBooking, dir, payment, partyName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!reason.trim()) {
      setError("Isi alasan koreksi untuk jejak audit (audit trail).");
      return;
    }
    if (mode === "reallocate" && !targetBookingId) {
      setError("Pilih booking tujuan pemindahan alokasi payment.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        mode === "void"
          ? `/api/payments/${payment.id}/void`
          : `/api/payments/${payment.id}/reallocate`;
      const payload =
        mode === "void"
          ? { reason: reason.trim(), correctionDate }
          : {
              targetBookingId: Number(targetBookingId),
              reason: reason.trim(),
              correctionDate,
            };

      const res = await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Gagal memproses koreksi payment.");
      }

      if (mode === "void") {
        onCompleted(
          `Void & Reversal ${json.reversalPayment?.number || ""} berhasil dibuat. Saldo kas & booking terkoreksi bersih.`
        );
      } else {
        onCompleted(
          `Payment ${payment.number} dipindahkan ke ${targetBooking?.reference || "booking tujuan"} via ${json.reallocatedPayment?.number || ""}. Saldo kas bank tidak berubah.`,
          Number(targetBookingId)
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan koreksi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Koreksi Aman Payment"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#002B8F] bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-widest text-[#FFB98A]">
              APPEND-ONLY AUDIT CORRECTION
            </div>
            <h2 className="mt-0.5 text-base font-black">
              Koreksi Payment {payment.number}
            </h2>
            <p className="mt-0.5 text-xs text-white/80">
              Data historis tetap utuh sebagai audit trail; saldo kas &amp; booking terkoreksi tanpa selisih.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="shrink-0 rounded-lg p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
            aria-label="Tutup"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
            {/* Summary of Original Payment */}
            <div className="grid grid-cols-1 gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  Arah &amp; Akun
                </span>
                <strong className="text-slate-900">
                  {dir === "in" ? "Pay In" : "Pay Out"} · {accountName(payment.accountId)}
                </strong>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  Nominal &amp; Kurs Awal
                </span>
                <strong className="block font-mono tabular-nums whitespace-nowrap text-slate-900">
                  {fmtMoney(payment.amount, payment.currency)}
                </strong>
                <span className="block font-mono tabular-nums text-[10px] text-slate-500">
                  Kurs Rp {Number(payment.actualRate || 1).toLocaleString("id-ID")} ·{" "}
                  {fmtMoney(payment.baseAmount, "IDR")}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  Booking Saat Ini
                </span>
                <strong className="font-mono text-slate-900 break-all">
                  {currentBooking?.reference || "General"}
                </strong>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-bold uppercase text-slate-500">
                  Pihak &amp; Tanggal
                </span>
                <strong className="block truncate text-slate-900">
                  {partyName(payment.partyId)}
                </strong>
                <span className="block font-mono tabular-nums text-[10px] text-slate-500">
                  {payment.transactionDate}
                </span>
              </div>
            </div>

          {/* Mode Selector */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setMode("void");
                setError("");
              }}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                mode === "void"
                  ? "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <RotateCcw
                size={18}
                className={mode === "void" ? "mt-0.5 text-rose-600" : "mt-0.5 text-slate-400"}
              />
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Void / Jurnal Balik (Reversal)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Untuk salah nominal, salah kurs, salah rekening, atau dobel input. Menihilkan dampak lalu input ulang yang benar.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("reallocate");
                setError("");
              }}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                mode === "reallocate"
                  ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <ArrowRightLeft
                size={18}
                className={
                  mode === "reallocate" ? "mt-0.5 text-blue-600" : "mt-0.5 text-slate-400"
                }
              />
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Pindah Buku (Re-allocate Booking)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Uang di rekening bank sudah benar, hanya salah pilih booking. Saldo kas bank tetap 0 perubahan.
                </div>
              </div>
            </button>
          </div>

          {mode === "reallocate" && (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                Pilih Booking Tujuan <span className="text-rose-600">*</span>
              </label>
              <select
                required
                value={targetBookingId}
                onChange={(e) => setTargetBookingId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">-- Pilih booking tujuan yang benar --</option>
                {eligibleTargets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.reference} · {b.service} · {partyName(dir === "in" ? b.clientId : b.vendorId)} (
                    {fmtMoney(dir === "in" ? b.sell : b.hpp, dir === "in" ? b.clientCurrency || b.currency : b.vendorCurrency || b.currency)}
                    )
                  </option>
                ))}
              </select>

              {targetPreview && targetBooking && (
                <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-[11px] text-blue-900">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-blue-600" />
                  <div>
                    <strong>Simulasi Pindah Buku ke {targetBooking.reference}:</strong>{" "}
                    Pihak menjadi <strong>{targetPreview.targetParty}</strong> · Nilai masuk sebesar{" "}
                    <strong className="font-mono">
                      {fmtMoney(
                        targetPreview.conv.convertedAmount,
                        targetPreview.targetOriginCur
                      )}
                    </strong>{" "}
                    ({fmtMoney(payment.baseAmount, "IDR")}). Saldo rekening{" "}
                    <strong>{accountName(payment.accountId)}</strong> tidak berubah (net 0).
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Tanggal Jurnal Koreksi
              </label>
              <input
                type="date"
                required
                value={correctionDate}
                onChange={(e) => setCorrectionDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Alasan Koreksi (Wajib untuk Audit Trail){" "}
                <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  mode === "void"
                    ? "Misal: Salah input nominal transfer / salah kurs transaksi"
                    : "Misal: Dana transfer sebenarnya untuk invoice booking tujuan"
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-900">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" />
            <div>
              <strong>Jaminan Nol Selisih:</strong> Jurnal pembalik mengunci kurs awal (
              <span className="font-mono">
                Rp {Number(payment.actualRate || 1).toLocaleString("id-ID")}
              </span>
              ) sehingga dampak IDR (<span className="font-mono">{fmtMoney(payment.baseAmount, "IDR")}</span>) dan valuta asal batal tepat <strong className="font-mono">0,00</strong> tanpa memunculkan selisih kurs semu.
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              data-enter-approve="true"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
                mode === "void"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-blue-600 hover:bg-blue-700"
              } disabled:opacity-60`}
            >
              {mode === "void" ? <RotateCcw size={14} /> : <ArrowRightLeft size={14} />}
              <span>
                {submitting
                  ? "Memproses..."
                  : mode === "void"
                  ? "Eksekusi Void & Reversal"
                  : "Eksekusi Pindah Buku"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
