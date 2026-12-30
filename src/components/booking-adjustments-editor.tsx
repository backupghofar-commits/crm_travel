"use client";

import { Plus, Minus, Trash2 } from "lucide-react";
import {
  computeBookingAdjustments,
  createBookingAdjustmentItem,
  type BookingAdjustmentItem,
  type BookingAdjustmentTarget,
  type BookingAdjustmentType,
} from "@/lib/calc";

interface BookingAdjustmentsEditorProps {
  items: BookingAdjustmentItem[];
  onChange: (next: BookingAdjustmentItem[]) => void;
  clientCurrency: string;
  vendorCurrency: string;
  compact?: boolean;
}

function fmtMoney(val: number, cur: string) {
  const abs = Math.abs(Number(val) || 0);
  const c = (cur || "IDR").toUpperCase();
  const str = abs.toLocaleString("en-US", {
    minimumFractionDigits: c === "IDR" ? 0 : 2,
    maximumFractionDigits: c === "IDR" ? 0 : 2,
  });
  return `${val < 0 ? "-" : ""}${c} ${str}`;
}

export default function BookingAdjustmentsEditor({
  items,
  onChange,
  clientCurrency,
  vendorCurrency,
  compact = false,
}: BookingAdjustmentsEditorProps) {
  const totals = computeBookingAdjustments(items);

  const addRow = (type: BookingAdjustmentType, appliesTo: BookingAdjustmentTarget = "SELL") => {
    onChange([...items, createBookingAdjustmentItem(type, appliesTo)]);
  };

  const updateRow = (id: string, patch: Partial<BookingAdjustmentItem>) => {
    onChange(
      items.map((row) => {
        if (row.id !== id) return row;
        const merged: BookingAdjustmentItem = { ...row, ...patch };
        const qty = Number.isFinite(Number(merged.quantity)) && Number(merged.quantity) > 0 ? Number(merged.quantity) : 1;
        const unitPrice = Number.isFinite(Number(merged.unitPrice)) ? Math.abs(Number(merged.unitPrice)) : 0;
        const mag = Math.round(qty * unitPrice * 100) / 100;
        return {
          ...merged,
          quantity: merged.quantity,
          unitPrice,
          amount: merged.type === "DEDUCT" ? -mag : mag,
        };
      })
    );
  };

  const removeRow = (id: string) => {
    onChange(items.filter((row) => row.id !== id));
  };

  return (
    <div
      className={`rounded-xl border border-slate-300 bg-white ${compact ? "p-3" : "p-3.5"} space-y-2.5 my-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11.5px] font-extrabold uppercase tracking-wide text-[#002B8F]">
            Penambahan / Pengurangan Biaya Lain (Otomatis ke Invoice &amp; GL)
          </div>
          <p className="text-[10.5px] text-slate-600 m-0">
            Tambahkan baris biaya tambahan (surcharge, extra service, tipping, handling) atau pengurangan (diskon, potongan, cashback) yang langsung dihitung ke total booking, Invoice, dan jurnal akuntansi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => addRow("ADD", "SELL")}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
          >
            <Plus size={13} />
            <span>Tambah Biaya</span>
          </button>
          <button
            type="button"
            onClick={() => addRow("DEDUCT", "SELL")}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-800 hover:bg-rose-100 transition-colors cursor-pointer"
          >
            <Minus size={13} />
            <span>Pengurangan / Diskon</span>
          </button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-600 text-left">
                <th className="px-2 py-1.5 font-bold w-[125px]">Jenis</th>
                <th className="px-2 py-1.5 font-bold w-[135px]">Berlaku Pada</th>
                <th className="px-2 py-1.5 font-bold min-w-[180px]">Keterangan / Item</th>
                <th className="px-2 py-1.5 font-bold w-[72px] text-center">Qty</th>
                <th className="px-2 py-1.5 font-bold w-[82px]">Satuan</th>
                <th className="px-2 py-1.5 font-bold w-[125px] text-right">Nominal Satuan</th>
                <th className="px-2 py-1.5 font-bold w-[130px] text-right">Subtotal</th>
                <th className="px-2 py-1.5 font-bold w-[36px] text-center" />
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const isDeduct = row.type === "DEDUCT";
                const qty = Number(row.quantity) > 0 ? Number(row.quantity) : 1;
                const mag = Math.round(qty * Math.abs(Number(row.unitPrice) || 0) * 100) / 100;
                const signed = isDeduct ? -mag : mag;
                const rowCurrency = row.appliesTo === "HPP" ? vendorCurrency : clientCurrency;
                return (
                  <tr
                    key={row.id}
                    className={`border-t border-slate-200 ${isDeduct ? "bg-rose-50/40" : "bg-emerald-50/30"}`}
                  >
                    <td className="px-2 py-1.5">
                      <select
                        value={row.type}
                        onChange={(e) =>
                          updateRow(row.id, { type: e.target.value as BookingAdjustmentType })
                        }
                        className={`w-full rounded border px-1.5 py-1 text-[11px] font-bold ${
                          isDeduct
                            ? "border-rose-300 bg-rose-50 text-rose-800"
                            : "border-emerald-300 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        <option value="ADD">+ Tambah</option>
                        <option value="DEDUCT">− Kurang</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={row.appliesTo || "SELL"}
                        onChange={(e) =>
                          updateRow(row.id, {
                            appliesTo: e.target.value as BookingAdjustmentTarget,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-semibold text-slate-800"
                      >
                        <option value="SELL">Jual (Invoice)</option>
                        <option value="HPP">HPP (Vendor)</option>
                        <option value="BOTH">Jual &amp; HPP</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        maxLength={240}
                        placeholder={
                          isDeduct
                            ? "cth: Diskon Repeat Agent / Potongan Upgrade"
                            : "cth: Extra Bagasi / Late Checkout / Handling"
                        }
                        value={row.description}
                        onChange={(e) => updateRow(row.id, { description: e.target.value })}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={row.quantity || ""}
                        onChange={(e) =>
                          updateRow(row.id, {
                            quantity: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)),
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-center font-mono"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        maxLength={40}
                        placeholder="paket"
                        value={row.unit || ""}
                        onChange={(e) => updateRow(row.id, { unit: e.target.value })}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-700"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={row.unitPrice || ""}
                        onChange={(e) =>
                          updateRow(row.id, {
                            unitPrice: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-right font-mono font-semibold"
                      />
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right font-mono font-bold whitespace-nowrap ${
                        isDeduct ? "text-rose-700" : "text-emerald-700"
                      }`}
                    >
                      {fmtMoney(signed, rowCurrency)}
                    </td>
                    <td className="px-1.5 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        title="Hapus baris"
                        className="inline-flex h-6 w-6 items-center justify-center rounded border border-transparent text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-600">
              Penambahan (Sell):{" "}
              <strong className="font-mono text-emerald-700">
                +{fmtMoney(totals.addSell, clientCurrency)}
              </strong>
            </span>
            <span className="text-slate-600">
              Pengurangan (Sell):{" "}
              <strong className="font-mono text-rose-700">
                −{fmtMoney(totals.deductSell, clientCurrency)}
              </strong>
            </span>
            {(totals.addHpp > 0 || totals.deductHpp > 0) && (
              <span className="text-slate-600">
                Dampak HPP:{" "}
                <strong
                  className={`font-mono ${
                    totals.netHpp < 0 ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {totals.netHpp >= 0 ? "+" : ""}
                  {fmtMoney(totals.netHpp, vendorCurrency)}
                </strong>
              </span>
            )}
          </div>
          <div className="font-semibold text-slate-800">
            Dampak Bersih Invoice:{" "}
            <strong
              className={`font-mono ${
                totals.netSell < 0
                  ? "text-rose-700"
                  : totals.netSell > 0
                  ? "text-emerald-700"
                  : "text-slate-700"
              }`}
            >
              {totals.netSell >= 0 ? "+" : ""}
              {fmtMoney(totals.netSell, clientCurrency)}
            </strong>
          </div>
        </div>
      )}
    </div>
  );
}
