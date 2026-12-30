"use client";

import { Plus, Trash2, CheckCircle2 } from "lucide-react";
import {
  addDays,
  computeLaComponents,
  createOtherComponentItem,
  formatMoney,
  getOtherComponentPreset,
  OTHER_COMPONENT_PRESETS,
  TRIP_TYPE_OPTIONS,
  SEAT_CLASS_OPTIONS,
  type TripType,
  type SeatClass,
  type LaComponentItem,
  type OtherComponentType,
} from "@/lib/calc";

interface OtherComponentsEditorProps {
  components: LaComponentItem[];
  onChange: (next: LaComponentItem[]) => void;
  clientCurrency: string;
  vendorCurrency: string;
  defaultPax: number;
  defaultDays: number;
  defaultStartDate: string;
  allowEmpty?: boolean;
  compact?: boolean;
}

const CUSTOM_UNIT_SENTINEL = "__CUSTOM__";

export function OtherComponentsEditor({
  components,
  onChange,
  clientCurrency,
  vendorCurrency,
  defaultPax,
  defaultDays,
  defaultStartDate,
  allowEmpty = false,
  compact = false,
}: OtherComponentsEditorProps) {
  const safePax = Math.max(1, Number(defaultPax) || 1);
  const safeDays = Math.max(1, Number(defaultDays) || 1);
  const calc = computeLaComponents(
    components.map((c) => ({ ...c })),
    safePax
  );

  const addPreset = (type: OtherComponentType) => {
    const item = createOtherComponentItem(type, {
      defaultPax: safePax,
      defaultDays: safeDays,
      startDate: defaultStartDate,
    });
    onChange([...components, item]);
  };

  const removeItem = (id: string) => {
    if (!allowEmpty && components.length <= 1) return;
    onChange(components.filter((c) => c.id !== id));
  };

  const updateItem = (id: string, patch: Partial<LaComponentItem>) => {
    onChange(
      components.map((item) => {
        if (item.id !== id) return item;
        const next: LaComponentItem = { ...item, ...patch };
        const qty = Math.max(0, Number(next.quantity) || 0);
        const dur = Number(next.daysOrNights) > 0 ? Number(next.daysOrNights) : 1;
        if ((patch.daysOrNights !== undefined || patch.startDate !== undefined) && next.startDate) {
          next.endDate = dur > 1 ? addDays(next.startDate, dur) : next.startDate;
        }
        const sRate = Math.max(0, Number(next.sellRate) || 0);
        const cRate = Math.max(0, Number(next.costRate) || 0);
        const sub = computeLaComponents([{ ...next, quantity: qty, daysOrNights: dur, sellRate: sRate, costRate: cRate }], 1);
        next.subtotalSell = sub.totalSell;
        next.subtotalCost = sub.totalHpp;
        return next;
      })
    );
  };

  const handleTypeChange = (item: LaComponentItem, nextType: OtherComponentType) => {
    const prevPreset = getOtherComponentPreset(item.type);
    const nextPreset = getOtherComponentPreset(nextType);
    const isDefaultName =
      !item.name.trim() ||
      item.name.trim() === prevPreset.defaultName ||
      OTHER_COMPONENT_PRESETS.some((p) => p.defaultName === item.name.trim());
    const nextDur = nextPreset.usesDuration ? Math.max(1, safeDays) : 1;
    updateItem(item.id, {
      type: nextType,
      name: isDefaultName ? nextPreset.defaultName : item.name,
      unit: nextPreset.defaultUnit,
      daysOrNights: nextDur,
      quantity:
        nextPreset.defaultUnit === "pax" && item.quantity <= 1
          ? safePax
          : Math.max(1, Number(item.quantity) || 1),
    });
  };

  return (
    <div className={compact ? "space-y-2.5" : "space-y-3 mb-3.5"}>
      {/* Quick-add preset bar */}
      <div className="rounded-lg border border-[#D3E0F7] bg-[#EEF3FC]/70 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#002B8F]">
            Tambah Komponen Produk Other ({components.length} Item)
          </span>
          <span className="text-[10px] text-slate-600">
            Kolom form otomatis menyesuaikan jenis produk yang dipilih
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {OTHER_COMPONENT_PRESETS.map((preset) => (
            <button
              key={preset.type}
              type="button"
              onClick={() => addPreset(preset.type)}
              className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#002B8F] hover:bg-[#002B8F] hover:text-white transition"
            >
              <Plus size={11} />
              <span>{preset.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Adaptive component cards */}
      <div className="space-y-2.5">
        {components.map((item, idx) => {
          const preset = getOtherComponentPreset(item.type);
          const isKnownUnit = preset.unitOptions.includes(item.unit);
          const durVal = Math.max(1, Number(item.daysOrNights) || 1);
          const showDuration = preset.usesDuration || durVal > 1;
          const rowCalc = computeLaComponents([{ ...item }], 1);

          return (
            <div
              key={item.id || idx}
              className="rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-xs space-y-2.5"
            >
              {/* Row header: index, product type, custom name, remove */}
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-full sm:w-48 min-w-0 shrink-0">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">
                    #{idx + 1} Jenis Produk
                  </label>
                  <select
                    aria-label={`Jenis produk komponen ${idx + 1}`}
                    value={OTHER_COMPONENT_PRESETS.some((p) => p.type === item.type) ? item.type : "other"}
                    onChange={(e) => handleTypeChange(item, e.target.value as OtherComponentType)}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-[#002B8F] focus:border-[#002B8F] focus:outline-none"
                  >
                    {OTHER_COMPONENT_PRESETS.map((p) => (
                      <option key={p.type} value={p.type}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex-1 min-w-[200px] max-w-full">
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">
                    Nama Produk / Item
                  </label>
                  <input
                    type="text"
                    required
                    value={item.name}
                    placeholder={preset.defaultName}
                    onChange={(e) => updateItem(item.id, { name: e.target.value })}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-[#002B8F] focus:outline-none"
                  />
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    disabled={!allowEmpty && components.length <= 1}
                    onClick={() => removeItem(item.id)}
                    title="Hapus komponen"
                    aria-label={`Hapus komponen ${idx + 1}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* Adaptive specification fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">
                    {preset.specLabel}
                  </label>
                  <input
                    type="text"
                    value={item.route || ""}
                    placeholder={preset.specPlaceholder}
                    onChange={(e) => updateItem(item.id, { route: e.target.value })}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs focus:border-[#002B8F] focus:outline-none"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">
                    {preset.subDetailLabel}
                  </label>
                  <input
                    type="text"
                    value={item.roomType || ""}
                    placeholder={preset.subDetailPlaceholder}
                    onChange={(e) => updateItem(item.id, { roomType: e.target.value })}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs focus:border-[#002B8F] focus:outline-none"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">
                    {preset.refLabel}
                  </label>
                  <input
                    type="text"
                    value={item.confirmationCode || ""}
                    placeholder={preset.refPlaceholder}
                    onChange={(e) => updateItem(item.id, { confirmationCode: e.target.value })}
                    className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-mono focus:border-[#002B8F] focus:outline-none"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">
                    Tanggal Layanan
                  </label>
                  <input
                    type="date"
                    value={item.startDate || defaultStartDate || ""}
                    onChange={(e) => updateItem(item.id, { startDate: e.target.value })}
                    className="h-9 w-full min-w-[132px] rounded-md border border-slate-300 bg-white px-2 text-xs tabular-nums focus:border-[#002B8F] focus:outline-none"
                  />
                </div>
              </div>

              {(item.type === "vehicle" || item.type === "haramain") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="min-w-0">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                      Tipe Trip
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {TRIP_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateItem(item.id, { tripType: opt.value as TripType })}
                          className={`h-8 rounded-md border px-2 text-[11px] font-bold transition ${
                            item.tripType === opt.value
                              ? "border-[#002B8F] bg-[#002B8F] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                      Kelas Kursi (Seat Class)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SEAT_CLASS_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateItem(item.id, { seatClass: opt.value as SeatClass })}
                          className={`h-8 rounded-md border px-2 text-[11px] font-bold transition ${
                            item.seatClass === opt.value
                              ? "border-[#002B8F] bg-[#002B8F] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Quantity, Unit, optional Duration, Sell Rate, Cost Rate, Subtotal */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end bg-[#F8FAFC] rounded-lg border border-slate-200 p-2.5">
                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">Qty</label>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    required
                    value={item.quantity || ""}
                    onChange={(e) =>
                      updateItem(item.id, { quantity: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="h-9 w-full min-w-[64px] rounded-md border border-slate-300 bg-white px-2 text-xs font-mono tabular-nums font-bold text-right"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">Satuan</label>
                  <select
                    value={isKnownUnit ? item.unit : CUSTOM_UNIT_SENTINEL}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === CUSTOM_UNIT_SENTINEL) {
                        updateItem(item.id, { unit: isKnownUnit ? "" : item.unit });
                      } else {
                        updateItem(item.id, { unit: val });
                      }
                    }}
                    className="h-9 w-full min-w-[84px] rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold"
                  >
                    {preset.unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value={CUSTOM_UNIT_SENTINEL}>Kustom...</option>
                  </select>
                  {!isKnownUnit && (
                    <input
                      type="text"
                      value={item.unit}
                      maxLength={30}
                      placeholder="satuan..."
                      onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                      className="mt-1 h-8 w-full min-w-0 rounded border border-[#FFB98A] bg-white px-2 text-[11px]"
                    />
                  )}
                </div>

                <div className="min-w-0">
                  {showDuration ? (
                    <>
                      <label className="block text-[10px] font-bold text-slate-600 mb-0.5 whitespace-nowrap">
                        {preset.durationLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={durVal}
                        onChange={(e) =>
                          updateItem(item.id, {
                            daysOrNights: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                          })
                        }
                        className="h-9 w-full min-w-[64px] rounded-md border border-slate-300 bg-white px-2 text-xs font-mono tabular-nums font-bold text-right"
                      />
                    </>
                  ) : (
                    <label className="flex h-9 items-center gap-1.5 text-[10.5px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={false}
                        onChange={() => updateItem(item.id, { daysOrNights: Math.max(2, safeDays) })}
                      />
                      <span>× {preset.durationLabel}</span>
                    </label>
                  )}
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-emerald-700 mb-0.5 whitespace-nowrap">
                    Jual / {item.unit || "unit"} ({clientCurrency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    placeholder="0"
                    value={item.sellRate === 0 ? "" : item.sellRate}
                    onChange={(e) =>
                      updateItem(item.id, { sellRate: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="h-9 w-full min-w-[96px] rounded-md border border-emerald-300 bg-white px-2 text-xs font-mono tabular-nums font-bold text-right text-emerald-900"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-[10px] font-bold text-amber-700 mb-0.5 whitespace-nowrap">
                    HPP / {item.unit || "unit"} ({vendorCurrency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={item.costRate === 0 ? "" : item.costRate}
                    onChange={(e) =>
                      updateItem(item.id, { costRate: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="h-9 w-full min-w-[96px] rounded-md border border-amber-300 bg-white px-2 text-xs font-mono tabular-nums font-bold text-right text-amber-900"
                  />
                </div>

                <div className="min-w-0 col-span-2 sm:col-span-3 lg:col-span-1 text-right">
                  <span className="block text-[9.5px] font-bold uppercase text-slate-500 whitespace-nowrap">
                    Subtotal Jual
                  </span>
                  <strong className="block text-xs font-mono tabular-nums font-black text-slate-900 whitespace-nowrap">
                    {formatMoney(rowCalc.totalSell, clientCurrency)}
                  </strong>
                  <span className="block text-[9.5px] font-mono tabular-nums text-amber-700 whitespace-nowrap">
                    HPP: {formatMoney(rowCalc.totalHpp, vendorCurrency)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>{preset.hint}</span>
                {!preset.usesDuration && durVal > 1 && (
                  <button
                    type="button"
                    onClick={() => updateItem(item.id, { daysOrNights: 1 })}
                    className="text-[10px] font-semibold text-slate-600 underline hover:text-slate-900"
                  >
                    Reset pengali ke 1×
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Zero-discrepancy footer summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-emerald-800">
          <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
          <div className="min-w-0 text-[11px]">
            <strong>
              Total {components.length} Komponen Other · Selisih 0.00 {clientCurrency}
            </strong>
            <span className="block text-[10px] text-emerald-700">
              Otomatis tampil sebagai rincian baris pada Invoice, Confirmation Letter, dan Voucher.
            </span>
          </div>
        </div>
        <div className="shrink-0 text-right font-mono tabular-nums">
          <div className="text-xs font-black text-emerald-900 whitespace-nowrap">
            {formatMoney(calc.totalSell, clientCurrency)}
          </div>
          <div className="text-[10px] font-bold text-amber-800 whitespace-nowrap">
            HPP: {formatMoney(calc.totalHpp, vendorCurrency)}
          </div>
        </div>
      </div>
    </div>
  );
}
