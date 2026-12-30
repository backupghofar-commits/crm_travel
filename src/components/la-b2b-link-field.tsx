"use client";

import React, { useMemo } from "react";
import { AlertCircle, CheckCircle2, Layers, Link2 } from "lucide-react";
import type { LaB2bRevenueMode } from "@/lib/calc";

export interface LaB2bParentCandidate {
  id: number;
  reference: string;
  service: string;
  description: string;
  clientId: number | null;
  clientCurrency?: string;
  currency?: string;
  invoiceDate: string;
  status: string;
  serviceDetails?: string | null;
}

export interface LaB2bLinkFieldValue {
  enabled: boolean;
  parentBookingId: string;
  revenueMode: LaB2bRevenueMode;
}

interface LaB2bLinkFieldProps {
  value: LaB2bLinkFieldValue;
  onChange: (next: LaB2bLinkFieldValue, selectedParent?: LaB2bParentCandidate | null) => void;
  allBookings: LaB2bParentCandidate[];
  partyName: (id: number | null) => string;
  currentBookingId?: number;
  currentClientId?: string | number | null;
  currentTotalSell?: number;
  onSetZeroSell?: () => void;
  compact?: boolean;
}

function getParentPackageLabel(b: LaB2bParentCandidate): string {
  if (b.serviceDetails) {
    try {
      const parsed = JSON.parse(b.serviceDetails) as { packageName?: string };
      if (parsed?.packageName && String(parsed.packageName).trim()) {
        return String(parsed.packageName).trim();
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return b.description || "Paket LA B2B";
}

export function LaB2bLinkField({
  value,
  onChange,
  allBookings,
  partyName,
  currentBookingId,
  currentClientId,
  currentTotalSell,
  onSetZeroSell,
  compact = false,
}: LaB2bLinkFieldProps) {
  const candidates = useMemo(() => {
    const curClient = currentClientId != null && String(currentClientId).trim() !== "" ? String(currentClientId) : "";
    return allBookings
      .filter((b) => {
        if (currentBookingId != null && b.id === currentBookingId) return false;
        const svc = String(b.service || "").trim().toLowerCase();
        if (svc !== "la b2b" && svc !== "la-b2b") return false;
        const st = String(b.status || "").trim().toLowerCase();
        return st !== "cancelled" && st !== "dibatalkan" && st !== "archived";
      })
      .sort((a, b) => {
        const aSame = curClient && String(a.clientId ?? "") === curClient ? 1 : 0;
        const bSame = curClient && String(b.clientId ?? "") === curClient ? 1 : 0;
        if (aSame !== bSame) return bSame - aSame;
        return String(b.invoiceDate || "").localeCompare(String(a.invoiceDate || ""));
      });
  }, [allBookings, currentBookingId, currentClientId]);

  const selectedParent = useMemo(
    () => candidates.find((b) => String(b.id) === String(value.parentBookingId)) || null,
    [candidates, value.parentBookingId]
  );

  const showZeroSellHint =
    value.enabled &&
    value.revenueMode === "INCLUDED_IN_PARENT" &&
    typeof currentTotalSell === "number" &&
    currentTotalSell > 0.01;

  return (
    <div
      className={`rounded-xl border transition ${
        value.enabled
          ? "border-[#1d4ed8]/35 bg-[#EEF3FC]/65"
          : "border-slate-300 bg-slate-50/75"
      } ${compact ? "p-3" : "p-3.5"} space-y-3`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wide text-[#002B8F]">
            <Link2 size={14} className="shrink-0" />
            <span>Integrasi Booking Induk LA B2B (Anti Double Entry)</span>
          </div>
          <p className="m-0 text-[11px] leading-snug text-slate-600">
            Aktifkan jika komponen produk ini merupakan bagian dari paket <strong>LA B2B</strong> agar pendapatan &amp; piutang tidak terhitung ganda.
            HPP &amp; pembayaran vendor tetap tercatat di komponen ini.
          </p>
        </div>

        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs font-bold text-slate-800 whitespace-nowrap">
          <input
            type="checkbox"
            role="switch"
            aria-label="Bagian dari booking LA B2B"
            checked={value.enabled}
            onChange={(e) => {
              const checked = e.target.checked;
              const nextParent = checked
                ? selectedParent ?? candidates[0] ?? null
                : null;
              onChange(
                {
                  enabled: checked,
                  parentBookingId: checked ? (value.parentBookingId || (nextParent ? String(nextParent.id) : "")) : "",
                  revenueMode: value.revenueMode || "INCLUDED_IN_PARENT",
                },
                nextParent
              );
            }}
            className="h-4 w-4 accent-[#002B8F]"
          />
          <span>{value.enabled ? "Terhubung LA B2B" : "Berdiri Sendiri"}</span>
        </label>
      </div>

      {value.enabled && (
        <div className="space-y-3 border-t border-[#1d4ed8]/15 pt-3">
          {candidates.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
              <AlertCircle size={14} className="shrink-0 text-amber-700" />
              <span>Belum ada booking induk LA B2B aktif. Buat booking LA B2B terlebih dahulu untuk menautkan komponen ini.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                  Pilih Booking Induk LA B2B *
                </span>
                <select
                  required={value.enabled}
                  value={value.parentBookingId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const found = candidates.find((c) => String(c.id) === nextId) || null;
                    onChange({ ...value, parentBookingId: nextId }, found);
                  }}
                  className="h-9 w-full min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#002B8F] focus:outline-none"
                >
                  <option value="">-- Pilih Booking LA B2B --</option>
                  {candidates.map((c) => {
                    const pkg = getParentPackageLabel(c);
                    const clName = partyName(c.clientId);
                    const isSameClient =
                      currentClientId != null &&
                      String(currentClientId).trim() !== "" &&
                      String(c.clientId ?? "") === String(currentClientId);
                    return (
                      <option key={c.id} value={String(c.id)}>
                        {isSameClient ? "★ " : ""}
                        {c.reference} · {pkg} ({clName}) · {c.invoiceDate}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                  Perlakuan Pendapatan &amp; Piutang
                </span>
                <select
                  value={value.revenueMode}
                  onChange={(e) =>
                    onChange(
                      { ...value, revenueMode: e.target.value as LaB2bRevenueMode },
                      selectedParent
                    )
                  }
                  className="h-9 w-full min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#002B8F] focus:outline-none"
                >
                  <option value="INCLUDED_IN_PARENT">
                    Termasuk di LA B2B (Omzet &amp; AR ikut Induk — Rekomendasi)
                  </option>
                  <option value="SEPARATE_BILLING">
                    Tagihan Terpisah (Hanya ditautkan operasional ke LA B2B)
                  </option>
                </select>
              </label>
            </div>
          )}

          {selectedParent && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1d4ed8]/25 bg-white px-3 py-2 text-[11px] text-slate-700">
              <div className="flex min-w-0 items-center gap-2">
                <Layers size={14} className="shrink-0 text-[#002B8F]" />
                <span className="truncate">
                  Terhubung ke <strong className="text-[#002B8F]">{selectedParent.reference}</strong> ·{" "}
                  <strong>{getParentPackageLabel(selectedParent)}</strong> ({partyName(selectedParent.clientId)})
                </span>
              </div>
              {value.revenueMode === "INCLUDED_IN_PARENT" ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  <CheckCircle2 size={11} />
                  Anti Double Revenue Aktif
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-300">
                  Tagihan Terpisah
                </span>
              )}
            </div>
          )}

          {showZeroSellHint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-2 text-[11px] text-blue-950">
              <span>
                Pendapatan komponen ini otomatis <strong>dikecualikan dari total Omzet, AR, dan Jurnal AR</strong> agar tidak dobel dengan induk LA B2B.
                {onSetZeroSell ? " Anda juga dapat mengatur Harga Jual menjadi 0." : ""}
              </span>
              {onSetZeroSell && (
                <button
                  type="button"
                  onClick={onSetZeroSell}
                  className="shrink-0 rounded-md border border-[#002B8F]/30 bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#002B8F] transition hover:bg-[#EEF3FC]"
                >
                  Set Harga Jual = 0
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
