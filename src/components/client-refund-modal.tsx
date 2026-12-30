"use client";

import React, { useMemo, useState } from "react";
import { AlertCircle, ArrowLeftRight, CheckCircle2, RotateCcw, X } from "lucide-react";
import { apiFetch } from "@/lib/api-auth";
import {
  computeRefundableByOriginalPayment,
  type CrmBookingLike,
  type CrmPartyLike,
  type CrmPaymentLike,
} from "@/lib/crm-consolidation";
import { getDefaultManualRate } from "@/lib/calc";

export interface RefundAccountOption {
  id: number;
  code: string;
  name: string;
  type: string;
  currency: string;
}

interface ClientRefundModalProps {
  party: CrmPartyLike;
  booking: CrmBookingLike;
  bookingPayments: CrmPaymentLike[];
  accounts: RefundAccountOption[];
  initialOriginalPaymentId?: number | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function fmtMoney(amount: number, currency: string): string {
  const cur = String(currency || "SAR").toUpperCase();
  return `${cur} ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function ClientRefundModal({
  party,
  booking,
  bookingPayments,
  accounts,
  initialOriginalPaymentId = null,
  onClose,
  onSaved,
}: ClientRefundModalProps) {
  const options = useMemo(
    () => computeRefundableByOriginalPayment(booking, bookingPayments),
    [booking, bookingPayments]
  );
  const selectableOptions = useMemo(
    () => options.filter((opt) => opt.remainingRefundable > 0.009),
    [options]
  );

  const defaultSelected = useMemo(() => {
    if (
      initialOriginalPaymentId &&
      selectableOptions.some((o) => o.payment.id === initialOriginalPaymentId)
    ) {
      return initialOriginalPaymentId;
    }
    return selectableOptions[0]?.payment.id ?? null;
  }, [initialOriginalPaymentId, selectableOptions]);

  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.type === "ASSET"),
    [accounts]
  );

  const [originalPaymentId, setOriginalPaymentId] = useState<number | null>(defaultSelected);
  const selectedOpt = useMemo(
    () => options.find((o) => o.payment.id === originalPaymentId) || null,
    [options, originalPaymentId]
  );

  const originCurrency = String(booking.clientCurrency || booking.currency || "SAR").toUpperCase();
  const [currency, setCurrency] = useState<string>(originCurrency);
  const [amount, setAmount] = useState<string>(() =>
    selectedOpt ? String(selectedOpt.remainingRefundable) : ""
  );
  const [rate, setRate] = useState<string>(() =>
    currency === "IDR" ? "1" : String(getDefaultManualRate(currency))
  );
  const [transactionDate, setTransactionDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [accountId, setAccountId] = useState<string>(() => {
    const match = assetAccounts.find((a) => a.currency === originCurrency);
    return String(match?.id ?? assetAccounts[0]?.id ?? "");
  });
  const [method, setMethod] = useState<string>("Bank Transfer");
  const [reason, setReason] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSelectOriginal = (nextId: number) => {
    setOriginalPaymentId(nextId);
    const opt = options.find((o) => o.payment.id === nextId);
    if (opt) {
      setAmount(String(opt.remainingRefundable));
      setCurrency(opt.originCurrency);
      setRate(opt.originCurrency === "IDR" ? "1" : String(getDefaultManualRate(opt.originCurrency)));
    }
  };

  const handleCurrencyChange = (nextCur: string) => {
    setCurrency(nextCur);
    setRate(nextCur === "IDR" ? "1" : String(getDefaultManualRate(nextCur)));
    const matching = assetAccounts.find((a) => a.currency === nextCur);
    if (matching) setAccountId(String(matching.id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!originalPaymentId || !selectedOpt) {
      setError("Select an original Pay In transaction to refund.");
      return;
    }
    const parsedAmount = Number(amount);
    const parsedRate = currency === "IDR" ? 1 : Number(rate);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Enter a valid positive refund amount.");
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError("Enter a valid exchange rate.");
      return;
    }
    if (!accountId) {
      setError("Choose the source cash/bank account.");
      return;
    }
    if (!reason.trim()) {
      setError("Enter a clear refund reason for the audit trail.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        direction: "out",
        partyId: party.id,
        bookingId: booking.id,
        originalPaymentId,
        transactionDate,
        description: `Refund ${selectedOpt.payment.number} · ${booking.reference}`,
        currency,
        amount: parsedAmount,
        actualRate: parsedRate,
        originRate: originCurrency === "IDR" ? 1 : parsedRate,
        method,
        accountId: Number(accountId),
        notes: reason.trim(),
      };
      const res = await apiFetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to process client refund.");
      }
      onSaved(`Refund recorded for ${party.name} referencing ${selectedOpt.payment.number}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process client refund.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#0A1628]/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Issue Client Refund"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
              <RotateCcw size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0A1628]">Issue Client Refund</h2>
              <p className="text-xs text-slate-500">
                {party.name} · Booking <span className="font-semibold text-slate-700">{booking.reference}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close refund dialog"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {selectableOptions.length === 0 ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">No refundable Pay In transactions available</p>
                <p className="mt-0.5 text-amber-800">
                  Every approved Pay In on this booking has already been fully refunded or none exist yet.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Original Pay In Transaction (Required Reference)
                </label>
                <select
                  value={originalPaymentId ?? ""}
                  onChange={(e) => handleSelectOriginal(Number(e.target.value))}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none focus:ring-2 focus:ring-[#FF5A00]/20"
                >
                  {selectableOptions.map((opt) => (
                    <option key={opt.payment.id} value={opt.payment.id}>
                      {opt.payment.number} · {opt.payment.transactionDate} · Paid{" "}
                      {fmtMoney(opt.originalAmount, opt.originCurrency)} · Refundable{" "}
                      {fmtMoney(opt.remainingRefundable, opt.originCurrency)}
                    </option>
                  ))}
                </select>
                {selectedOpt && (
                  <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 border border-slate-200">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <CheckCircle2 size={12} className="text-emerald-600" />
                      Orig: {fmtMoney(selectedOpt.originalAmount, selectedOpt.originCurrency)}
                    </span>
                    <span>Already refunded: {fmtMoney(selectedOpt.refundedAmount, selectedOpt.originCurrency)}</span>
                    <span className="font-semibold text-amber-700">
                      Remaining: {fmtMoney(selectedOpt.remainingRefundable, selectedOpt.originCurrency)}
                    </span>
                    {selectedOpt.linkedRefundNumbers.length > 0 && (
                      <span className="text-slate-500">
                        Prior refs: {selectedOpt.linkedRefundNumbers.join(", ")}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Currency</label>
                  <select
                    value={currency}
                    onChange={(e) => handleCurrencyChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                  >
                    <option value="SAR">SAR</option>
                    <option value="USD">USD</option>
                    <option value="IDR">IDR</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Refund Amount</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    FX Rate to IDR
                  </label>
                  <input
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    required
                    disabled={currency === "IDR"}
                    value={currency === "IDR" ? "1" : rate}
                    onChange={(e) => setRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums text-slate-900 disabled:bg-slate-100 focus:border-[#FF5A00] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Refund Date</label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                    <option value="Wire Transfer">Wire Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Source Account</label>
                  <select
                    required
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                  >
                    {assetAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} · {acc.name} ({acc.currency})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Refund Reason / Audit Notes
                </label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Partial cancellation of 2 pax approved by Finance"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#FF5A00] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <ArrowLeftRight size={14} className="shrink-0 text-[#0A1628]" />
                <span>
                  Posts automatically as a linked <strong className="text-[#0A1628]">RFND</strong> entry
                  referencing <strong className="text-[#0A1628]">{selectedOpt?.payment.number || "—"}</strong>{" "}
                  and updates general ledger balances.
                </span>
              </div>
            </>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            {selectableOptions.length > 0 && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#e05000] disabled:opacity-60"
              >
                <RotateCcw size={14} />
                {saving ? "Processing..." : "Confirm Refund"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
