"use client";

import { apiFetch } from "@/lib/api-auth";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CopyCheck,
  ShieldCheck,
  X,
} from "lucide-react";
import { isPaymentVoidedOrReversal } from "@/lib/calc";
import type {
  CorrectionBookingLike,
  CorrectionPaymentLike,
} from "@/components/payment-correction-modal";

interface PartyOption {
  id: number;
  name: string;
  kind: string;
  code?: string;
}

interface BookingCorrectionModalProps {
  booking: CorrectionBookingLike;
  bookingPayments: CorrectionPaymentLike[];
  parties: PartyOption[];
  partyName: (id: number | null) => string;
  onClose: () => void;
  onCompleted: (message: string, replacementBookingId?: number) => void;
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function BookingCorrectionModal({
  booking,
  bookingPayments,
  parties,
  partyName,
  onClose,
  onCompleted,
}: BookingCorrectionModalProps) {
  const activePayments = useMemo(
    () => bookingPayments.filter((p) => !isPaymentVoidedOrReversal(p)),
    [bookingPayments]
  );

  const [mode, setMode] = useState<"cancel" | "replace">(
    activePayments.length > 0 ? "replace" : "cancel"
  );
  const [reason, setReason] = useState("");
  const [correctionDate, setCorrectionDate] = useState(todayIso());
  const [reversePayments, setReversePayments] = useState(true);
  const [reallocatePayments, setReallocatePayments] = useState(true);

  // Replacement fields
  const [reference, setReference] = useState(`${booking.reference}-REV`);
  const [clientId, setClientId] = useState(String(booking.clientId || ""));
  const [vendorId, setVendorId] = useState(String(booking.vendorId || ""));
  const [description, setDescription] = useState(booking.description || "");
  const [clientCurrency, setClientCurrency] = useState(
    (booking.clientCurrency || booking.currency || "SAR").toUpperCase()
  );
  const [vendorCurrency, setVendorCurrency] = useState(
    (booking.vendorCurrency || booking.currency || "SAR").toUpperCase()
  );
  const [sell, setSell] = useState(String(Number(booking.sell || 0)));
  const [hpp, setHpp] = useState(String(Number(booking.hpp || 0)));
  const [invoiceDate, setInvoiceDate] = useState(booking.invoiceDate || todayIso());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const clients = useMemo(() => parties.filter((p) => p.kind === "client"), [parties]);
  const vendors = useMemo(() => parties.filter((p) => p.kind === "vendor"), [parties]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!reason.trim()) {
      setError("Isi alasan koreksi/pembatalan booking untuk audit trail.");
      return;
    }

    setSubmitting(true);
    try {
      const body =
        mode === "cancel"
          ? {
              mode: "cancel",
              reason: reason.trim(),
              correctionDate,
              reversePayments,
            }
          : {
              mode: "replace",
              reason: reason.trim(),
              correctionDate,
              reallocatePayments,
              replacement: {
                reference: reference.trim(),
                clientId: Number(clientId),
                vendorId: Number(vendorId),
                description: description.trim(),
                clientCurrency,
                vendorCurrency,
                sell: Number(sell),
                hpp: Number(hpp),
                invoiceDate,
              },
            };

      const res = await apiFetch(`/api/bookings/${booking.id}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Gagal memproses koreksi booking.");
      }

      if (mode === "cancel") {
        onCompleted(
          `Booking ${booking.reference} dibatalkan aman (${json.reversedCount || 0} payment di-reversal tanpa selisih).`
        );
      } else {
        onCompleted(
          `Booking pengganti ${json.replacementBooking?.reference || ""} dibuat & ${json.reallocatedCount || 0} payment dipindahkan bersih tanpa selisih kas.`,
          json.replacementBooking?.id
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan saat koreksi booking.");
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
        aria-label="Koreksi atau Pembatalan Aman Booking"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#002B8F] bg-gradient-to-r from-[#002B8F] to-[#0D47C9] px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-widest text-[#FFB98A]">
              SAFE BOOKING CORRECTION
            </div>
            <h2 className="mt-0.5 text-base font-black">
              Koreksi / Batalkan Booking {booking.reference}
            </h2>
            <p className="mt-0.5 text-xs text-white/80">
              Pertahankan data booking lama sebagai arsip audit tanpa merusak mutasi kas yang sudah berjalan.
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
            {/* Active payment status banner */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-slate-900">
                  {booking.service} · {partyName(booking.clientId)} / {partyName(booking.vendorId)}
                </strong>
                <div className="text-[11px] text-slate-500">
                  Kontrak Awal: Jual {booking.clientCurrency || booking.currency}{" "}
                  {Number(booking.sell || 0).toLocaleString("en-US")} · HPP{" "}
                  {booking.vendorCurrency || booking.currency}{" "}
                  {Number(booking.hpp || 0).toLocaleString("en-US")}
                </div>
              </div>
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  activePayments.length > 0
                    ? "border border-amber-200 bg-amber-50 text-amber-800"
                    : "border border-slate-200 bg-white text-slate-600"
                }`}
              >
                {activePayments.length} Payment Aktif
              </span>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setMode("replace");
                setError("");
              }}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                mode === "replace"
                  ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <CopyCheck
                size={18}
                className={
                  mode === "replace" ? "mt-0.5 text-blue-600" : "mt-0.5 text-slate-400"
                }
              />
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Booking Pengganti &amp; Pindah Payment
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Batalkan booking lama, buat booking pengganti dengan angka/pihak yang benar, lalu pindahkan payment tanpa mengubah kas bank.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("cancel");
                setError("");
              }}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                mode === "cancel"
                  ? "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <Ban
                size={18}
                className={
                  mode === "cancel" ? "mt-0.5 text-rose-600" : "mt-0.5 text-slate-400"
                }
              />
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  Batalkan Booking (Cancel + Reversal)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Order batal / salah input ganda. Menihilkan AR/AP booking &amp; otomatis membuat jurnal balik untuk payment aktif.
                </div>
              </div>
            </button>
          </div>

          {mode === "replace" ? (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="text-xs font-extrabold text-slate-800">
                Data Booking Pengganti (Nilai Benar)
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Reference Baru
                  </label>
                  <input
                    type="text"
                    required
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Tanggal Booking / Invoice
                  </label>
                  <input
                    type="date"
                    required
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Deskripsi Layanan
                  </label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 border-t border-slate-200/80 pt-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Client / Agent
                  </label>
                  <select
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="">-- Pilih Client --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Vendor / Supplier
                  </label>
                  <select
                    required
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    <option value="">-- Pilih Vendor --</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    Harga Jual ({clientCurrency})
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={clientCurrency}
                      onChange={(e) => setClientCurrency(e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-900"
                    >
                      <option value="SAR">SAR</option>
                      <option value="USD">USD</option>
                      <option value="IDR">IDR</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={sell}
                      onChange={(e) => setSell(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    HPP Vendor ({vendorCurrency})
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={vendorCurrency}
                      onChange={(e) => setVendorCurrency(e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-900"
                    >
                      <option value="SAR">SAR</option>
                      <option value="USD">USD</option>
                      <option value="IDR">IDR</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={hpp}
                      onChange={(e) => setHpp(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {activePayments.length > 0 && (
                <label className="flex items-center gap-2 border-t border-slate-200/80 pt-3.5 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={reallocatePayments}
                    onChange={(e) => setReallocatePayments(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    Otomatis pindahkan {activePayments.length} payment aktif ke booking pengganti (nol perubahan saldo kas bank)
                  </span>
                </label>
              )}
            </div>
          ) : (
            activePayments.length > 0 && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                <input
                  type="checkbox"
                  checked={reversePayments}
                  onChange={(e) => setReversePayments(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-rose-600"
                />
                <span>
                  Otomatis buat jurnal balik (Reversal) untuk {activePayments.length} payment aktif menggunakan kurs awal sehingga kas &amp; AR/AP booking ini kembali tepat 0,00.
                </span>
              </label>
            )
          )}

          <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Tanggal Koreksi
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
                Alasan Koreksi / Pembatalan <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Misal: Salah input harga jual/client, diganti dengan data kontrak terbaru"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-900">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" />
            <div>
              Booking lama akan berstatus <strong>Cancelled</strong> dan otomatis dinihilkan dari total piutang/hutang aktif, tanpa menghapus histori dokumen atau transaksi.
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
              Tutup
            </button>
            <button
              type="submit"
              data-enter-approve="true"
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
                mode === "cancel"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-blue-600 hover:bg-blue-700"
              } disabled:opacity-60`}
            >
              {mode === "cancel" ? <Ban size={14} /> : <CopyCheck size={14} />}
              <span>
                {submitting
                  ? "Memproses..."
                  : mode === "cancel"
                  ? "Batalkan Booking Aman"
                  : "Buat Pengganti & Pindah Payment"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
