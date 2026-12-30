"use client";

import React, { useMemo } from "react";
import { Plus, Trash2, ShieldCheck } from "lucide-react";
import {
  addDays,
  calcDurationDays,
  createDefaultLaSummaryItem,
  sumLaSummaryItemsDecimal,
  type LaSummaryLineItem,
} from "@/lib/calc";
import { formatCurrency } from "@/components/booking-helpers";

const UNIT_OPTIONS = ["paket", "pax", "unit", "grup", "kamar", "bus", "trip", "layanan"] as const;

export interface LaSummaryItemsEditorProps {
  items: LaSummaryLineItem[];
  onChange: (next: LaSummaryLineItem[]) => void;
  clientCurrency: string;
  vendorCurrency: string;
  clientRateToIdr?: number;
  vendorRateToIdr?: number;
  defaultStartDate?: string;
  defaultDuration?: number;
  compact?: boolean;
}

const inputBase =
  "h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-[#002B8F] focus:outline-none focus:ring-2 focus:ring-[#002B8F]/15";

export function LaSummaryItemsEditor({
  items,
  onChange,
  clientCurrency,
  vendorCurrency,
  clientRateToIdr = 1,
  vendorRateToIdr = 1,
  defaultStartDate = "",
  defaultDuration = 1,
  compact = false,
}: LaSummaryItemsEditorProps) {
  const money = (v: number | string | null | undefined, cur: string) =>
    formatCurrency(v, cur);

  const summary = useMemo(() => sumLaSummaryItemsDecimal(items), [items]);
  const grossSell = Number(summary.grossSellStr);
  const discountTotal = Number(summary.discountTotalStr);
  const totalSell = Number(summary.totalSellStr);
  const totalHpp = Number(summary.totalHppStr);

  const effectiveClientRate = clientCurrency === "IDR" ? 1 : Math.max(0, Number(clientRateToIdr) || 0);
  const effectiveVendorRate = vendorCurrency === "IDR" ? 1 : Math.max(0, Number(vendorRateToIdr) || 0);
  const sellIdr = Math.round(totalSell * effectiveClientRate);
  const hppIdr = Math.round(totalHpp * effectiveVendorRate);
  const sameCurrency = clientCurrency === vendorCurrency;
  const marginPct =
    sameCurrency && totalSell > 0
      ? (((totalSell - totalHpp) / totalSell) * 100).toFixed(1)
      : sellIdr > 0 && hppIdr > 0
      ? (((sellIdr - hppIdr) / sellIdr) * 100).toFixed(1)
      : null;

  const updateItem = (idx: number, patch: Partial<LaSummaryLineItem>) => {
    const next = items.map((item, i) => {
      if (i !== idx) return item;
      const merged: LaSummaryLineItem = { ...item, ...patch };
      const dec = sumLaSummaryItemsDecimal([merged]);
      merged.total = Number(dec.itemTotals[0].totalStr);
      merged.subtotalCost = Number(dec.itemTotals[0].subtotalCostStr);
      return merged;
    });
    onChange(next);
  };

  const handleCheckInChange = (idx: number, newCheckIn: string) => {
    const item = items[idx];
    const dur = Math.max(1, Number(item.duration) || 1);
    let nextCheckOut = item.checkOut;
    let nextDur = dur;
    if (newCheckIn && /^\d{4}-\d{2}-\d{2}$/.test(newCheckIn)) {
      if (item.checkOut && /^\d{4}-\d{2}-\d{2}$/.test(item.checkOut) && item.checkOut > newCheckIn) {
        nextDur = calcDurationDays(newCheckIn, item.checkOut, dur);
      } else {
        nextCheckOut = addDays(newCheckIn, dur);
      }
    }
    updateItem(idx, { checkIn: newCheckIn, checkOut: nextCheckOut, duration: nextDur });
  };

  const handleCheckOutChange = (idx: number, newCheckOut: string) => {
    const item = items[idx];
    let nextDur = Math.max(1, Number(item.duration) || 1);
    if (
      item.checkIn &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.checkIn) &&
      newCheckOut &&
      /^\d{4}-\d{2}-\d{2}$/.test(newCheckOut)
    ) {
      if (newCheckOut >= item.checkIn) {
        nextDur = calcDurationDays(item.checkIn, newCheckOut, 1);
      }
    }
    updateItem(idx, { checkOut: newCheckOut, duration: nextDur });
  };

  const handleDurationChange = (idx: number, rawVal: string) => {
    const item = items[idx];
    const dur = Math.max(1, Math.floor(Number(rawVal) || 1));
    const nextCheckOut =
      item.checkIn && /^\d{4}-\d{2}-\d{2}$/.test(item.checkIn)
        ? addDays(item.checkIn, dur)
        : item.checkOut;
    updateItem(idx, { duration: dur, checkOut: nextCheckOut });
  };

  const handleAdd = () => {
    const newItem = createDefaultLaSummaryItem({
      checkIn: defaultStartDate || undefined,
      duration: Math.max(1, defaultDuration || 1),
      unit: "paket",
      quantity: 1,
    });
    onChange([...items, newItem]);
  };

  const handleRemove = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  const showTable = !compact;

  return (
    <div className="min-w-0 max-w-full rounded-xl border border-[#CBD2DF] bg-white">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-t-xl border-b border-[#D3E0F7] bg-[#EEF3FC] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <strong className="block text-[11.5px] font-extrabold uppercase tracking-wide text-[#002B8F]">
            Daftar Item Booking LA B2B (Tanpa Rincian Komponen)
          </strong>
          <span className="mt-0.5 block text-[10.5px] leading-snug text-slate-600">
            Total = <strong>Qty × Harga Satuan</strong>{discountTotal > 0 ? " × (1 − Diskon %)" : " (diskon % opsional)"} · Durasi hanya informasi jadwal (tidak dikalikan).
          </span>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#002B8F] px-3.5 text-[11px] font-bold text-white transition-colors hover:bg-[#0D47C9]"
        >
          <Plus size={13} />
          Tambah Item Produk
        </button>
      </div>

      {/* Empty State */}
      {items.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-slate-500">
          Belum ada item produk. Klik <strong>Tambah Item Produk</strong> untuk menambahkan baris LA B2B.
        </div>
      ) : (
        <>
          {/* Desktop Wide Table (hidden on compact modals & < xl viewports to prevent squeezing) */}
          {showTable && (
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="w-10 whitespace-nowrap px-2.5 py-2.5 text-center">#</th>
                    <th className="min-w-[220px] whitespace-nowrap px-2.5 py-2.5">Item Produk</th>
                    <th className="w-[144px] whitespace-nowrap px-2 py-2.5 text-center">Qty / Satuan</th>
                    <th className="w-[144px] whitespace-nowrap px-2 py-2.5">Check in</th>
                    <th className="w-[144px] whitespace-nowrap px-2 py-2.5">Check Out</th>
                    <th
                      className="w-[78px] whitespace-nowrap px-2 py-2.5 text-center"
                      title="Informasi jadwal (tidak menjadi pengali harga)"
                    >
                      Durasi*
                    </th>
                    <th className="w-[128px] whitespace-nowrap px-2 py-2.5 text-right">Harga ({clientCurrency})</th>
                    <th className="w-[124px] whitespace-nowrap px-2 py-2.5 text-right text-amber-700">HPP ({vendorCurrency})</th>
                    <th className="w-[82px] whitespace-nowrap px-2 py-2.5 text-right">Diskon %</th>
                    <th className="w-[140px] whitespace-nowrap px-2.5 py-2.5 text-right">Total ({clientCurrency})</th>
                    <th className="w-10 whitespace-nowrap px-2 py-2.5 text-center" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item, idx) => {
                    const rowTotals = summary.itemTotals[idx];
                    const rowTotalNum = Number(rowTotals?.totalStr || 0);
                    const rowDiscNum = Number(rowTotals?.discountStr || 0);
                    const invalidDate = Boolean(item.checkIn && item.checkOut && item.checkOut < item.checkIn);

                    return (
                      <tr key={item.id || idx} className="align-top hover:bg-slate-50/70">
                        <td className="px-2 py-3 text-center font-mono text-[10.5px] font-bold text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            required
                            maxLength={200}
                            placeholder="cth: Paket LA Umrah VIP 9 Hari"
                            value={item.productName}
                            onChange={(e) => updateItem(idx, { productName: e.target.value })}
                            className={`${inputBase} min-w-[200px] font-medium`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              required
                              min={0.01}
                              step="any"
                              value={item.quantity}
                              onChange={(e) =>
                                updateItem(idx, { quantity: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={`${inputBase} min-w-[60px] px-1.5 text-center font-mono tabular-nums`}
                            />
                            <select
                              value={item.unit || "paket"}
                              onChange={(e) => updateItem(idx, { unit: e.target.value })}
                              className={`${inputBase} w-[70px] shrink-0 px-1 text-[11px]`}
                              aria-label="Satuan"
                            >
                              {UNIT_OPTIONS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="date"
                            value={item.checkIn}
                            onChange={(e) => handleCheckInChange(idx, e.target.value)}
                            className={`${inputBase} min-w-[132px] px-2 font-mono text-[11px] tabular-nums`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="date"
                            min={item.checkIn || undefined}
                            value={item.checkOut}
                            onChange={(e) => handleCheckOutChange(idx, e.target.value)}
                            className={`${inputBase} min-w-[132px] px-2 font-mono text-[11px] tabular-nums ${
                              invalidDate ? "border-rose-500 text-rose-700" : ""
                            }`}
                          />
                          {invalidDate && (
                            <span className="mt-0.5 block text-[9.5px] font-semibold text-rose-600">
                              &lt; Check in
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={item.duration}
                            onChange={(e) => handleDurationChange(idx, e.target.value)}
                            className={`${inputBase} min-w-[60px] px-1.5 text-center font-mono tabular-nums`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="0.00"
                            value={item.unitPrice === 0 ? "" : item.unitPrice}
                            onChange={(e) =>
                              updateItem(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className={`${inputBase} min-w-[104px] text-right font-mono tabular-nums`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            placeholder="0.00"
                            value={item.costRate === 0 ? "" : item.costRate}
                            onChange={(e) =>
                              updateItem(idx, { costRate: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className={`${inputBase} min-w-[100px] border-amber-300 bg-amber-50/40 text-right font-mono text-amber-900 tabular-nums`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            placeholder="0"
                            value={item.discountPercent === 0 ? "" : item.discountPercent}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              const clamped = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;
                              updateItem(idx, { discountPercent: clamped });
                            }}
                            className={`${inputBase} min-w-[62px] px-1.5 text-right font-mono tabular-nums`}
                          />
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          <strong className="block whitespace-nowrap text-xs font-extrabold text-slate-900">
                            {money(rowTotalNum, clientCurrency)}
                          </strong>
                          {rowDiscNum > 0 && (
                            <span className="mt-0.5 block whitespace-nowrap text-[9.5px] text-rose-600">
                              −{money(rowDiscNum, clientCurrency)}
                            </span>
                          )}
                          {clientCurrency !== "IDR" && effectiveClientRate > 0 && (
                            <span className="mt-0.5 block whitespace-nowrap text-[9.5px] text-slate-500">
                              ≈ {money(Math.round(rowTotalNum * effectiveClientRate), "IDR")}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemove(idx)}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-rose-600 transition-colors hover:bg-rose-50"
                            title="Hapus baris"
                            aria-label={`Hapus baris ${idx + 1}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Responsive Card Stack (used in compact modals & below xl breakpoint so nothing collides) */}
          <div className={showTable ? "divide-y divide-slate-200 xl:hidden" : "divide-y divide-slate-200"}>
            {items.map((item, idx) => {
              const rowTotals = summary.itemTotals[idx];
              const rowTotalNum = Number(rowTotals?.totalStr || 0);
              const rowDiscNum = Number(rowTotals?.discountStr || 0);
              const invalidDate = Boolean(item.checkIn && item.checkOut && item.checkOut < item.checkIn);

              return (
                <div key={item.id || idx} className="space-y-3 p-3 sm:p-3.5">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        #{idx + 1} Item Produk
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        placeholder="cth: Paket LA Umrah VIP 9 Hari Makkah–Madinah"
                        value={item.productName}
                        onChange={(e) => updateItem(idx, { productName: e.target.value })}
                        className={`${inputBase} font-medium`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemove(idx)}
                      className="mt-5 inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-rose-200 text-rose-600 transition-colors hover:bg-rose-50"
                      title="Hapus baris"
                      aria-label={`Hapus baris ${idx + 1}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Qty
                      </label>
                      <input
                        type="number"
                        required
                        min={0.01}
                        step="any"
                        value={item.quantity}
                        onChange={(e) =>
                          updateItem(idx, { quantity: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className={`${inputBase} text-center font-mono tabular-nums`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Satuan
                      </label>
                      <select
                        value={item.unit || "paket"}
                        onChange={(e) => updateItem(idx, { unit: e.target.value })}
                        className={inputBase}
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Check in
                      </label>
                      <input
                        type="date"
                        value={item.checkIn}
                        onChange={(e) => handleCheckInChange(idx, e.target.value)}
                        className={`${inputBase} px-2 font-mono text-[11px] tabular-nums`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Check Out
                      </label>
                      <input
                        type="date"
                        min={item.checkIn || undefined}
                        value={item.checkOut}
                        onChange={(e) => handleCheckOutChange(idx, e.target.value)}
                        className={`${inputBase} px-2 font-mono text-[11px] tabular-nums ${
                          invalidDate ? "border-rose-500 text-rose-700" : ""
                        }`}
                      />
                      {invalidDate && (
                        <span className="mt-0.5 block text-[9.5px] font-semibold text-rose-600">
                          Harus ≥ Check in
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Durasi (Info)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={item.duration}
                        onChange={(e) => handleDurationChange(idx, e.target.value)}
                        className={`${inputBase} text-center font-mono tabular-nums`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Harga ({clientCurrency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0.00"
                        value={item.unitPrice === 0 ? "" : item.unitPrice}
                        onChange={(e) =>
                          updateItem(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className={`${inputBase} text-right font-mono tabular-nums`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-amber-700">
                        HPP ({vendorCurrency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        placeholder="0.00"
                        value={item.costRate === 0 ? "" : item.costRate}
                        onChange={(e) =>
                          updateItem(idx, { costRate: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className={`${inputBase} border-amber-300 bg-amber-50/40 text-right font-mono text-amber-900 tabular-nums`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Diskon (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        placeholder="0"
                        value={item.discountPercent === 0 ? "" : item.discountPercent}
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const clamped = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;
                          updateItem(idx, { discountPercent: clamped });
                        }}
                        className={`${inputBase} text-right font-mono tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                      Total Baris #{idx + 1}
                    </span>
                    <div className="text-right font-mono tabular-nums">
                      <strong className="block whitespace-nowrap text-xs font-extrabold text-slate-900">
                        {money(rowTotalNum, clientCurrency)}
                      </strong>
                      {rowDiscNum > 0 && (
                        <span className="block whitespace-nowrap text-[10px] text-rose-600">
                          Diskon −{money(rowDiscNum, clientCurrency)}
                        </span>
                      )}
                      {clientCurrency !== "IDR" && effectiveClientRate > 0 && (
                        <span className="block whitespace-nowrap text-[10px] text-slate-500">
                          ≈ {money(Math.round(rowTotalNum * effectiveClientRate), "IDR")}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Footer Totals Strip (clean wrapping + separated conversion lines) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-emerald-200 bg-emerald-50/80 px-3.5 py-3">
        <div className="flex min-w-0 flex-1 basis-[220px] items-start gap-2 text-emerald-900">
          <ShieldCheck size={17} className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="min-w-0 text-[11px] leading-snug">
            <strong className="block font-extrabold">
              Rekonsiliasi 0.00 {clientCurrency} Selisih · {items.length} Item Produk
            </strong>
            <span className="mt-0.5 block text-emerald-700">
              Subtotal Gross: <span className="whitespace-nowrap font-mono tabular-nums">{money(grossSell, clientCurrency)}</span>
              {discountTotal > 0 && (
                <>
                  {" · "}Diskon: <span className="whitespace-nowrap font-mono tabular-nums">−{money(discountTotal, clientCurrency)}</span>
                </>
              )}
              {marginPct !== null && ` · Est. Margin: ${marginPct}%`}
            </span>
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-4 text-right font-mono tabular-nums sm:flex sm:items-start sm:gap-6">
          <div className="min-w-0">
            <span className="block whitespace-nowrap text-[9.5px] font-bold uppercase text-amber-700">
              Total HPP ({vendorCurrency})
            </span>
            <strong className="mt-0.5 block whitespace-nowrap text-xs font-extrabold text-amber-900">
              {money(totalHpp, vendorCurrency)}
            </strong>
            {vendorCurrency !== "IDR" && effectiveVendorRate > 0 && (
              <span className="mt-0.5 block whitespace-nowrap text-[9.5px] text-amber-700/80">
                ≈ {money(hppIdr, "IDR")}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <span className="block whitespace-nowrap text-[9.5px] font-bold uppercase text-emerald-700">
              Total Jual Net ({clientCurrency})
            </span>
            <strong className="mt-0.5 block whitespace-nowrap text-sm font-black text-emerald-950">
              {money(totalSell, clientCurrency)}
            </strong>
            {clientCurrency !== "IDR" && effectiveClientRate > 0 && (
              <span className="mt-0.5 block whitespace-nowrap text-[9.5px] text-emerald-700">
                ≈ {money(sellIdr, "IDR")}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
