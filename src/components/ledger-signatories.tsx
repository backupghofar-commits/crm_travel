"use client";

import React from "react";
import { RotateCcw, Stamp, PenTool } from "lucide-react";
import type {
  CompanySignatoryLike,
  LedgerSignatories,
} from "@/lib/statement-calc";

export interface LedgerSignatureBlockProps {
  signatories: LedgerSignatories;
  companyProfile?: CompanySignatoryLike | null;
  documentLabel?: string;
  generatedDateText?: string;
  compact?: boolean;
}

export function LedgerSignatureBlock({
  signatories,
  companyProfile,
  documentLabel = "Verified Financial Ledger",
  generatedDateText,
  compact = false,
}: LedgerSignatureBlockProps) {
  const showSig = signatories.showSignature !== false;
  const showStmp = signatories.showStamp !== false;
  const hasSigImg = showSig && Boolean(companyProfile?.signatureData);
  const hasStampImg = showStmp && Boolean(companyProfile?.stampData);
  const stampDate = generatedDateText || new Date().toISOString().slice(0, 10);

  return (
    <div
      className={`print-avoid-break mt-3 pt-3 border-t border-dashed border-slate-300 ${
        compact ? "text-[10px]" : "text-xs"
      }`}
      style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-slate-500">
        <div>
          <strong className="text-slate-800">{companyProfile?.companyName || "TAMIMA"}</strong>
          <span className="ml-1.5">· {documentLabel}</span>
        </div>
        <div className="font-mono text-[9px] text-slate-400">
          Generated: {stampDate}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {/* RECEIVED BY */}
        <div className="flex flex-col justify-between text-center border border-slate-200 rounded-lg p-2.5 bg-slate-50/70 min-h-[112px]">
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Received by
          </span>
          <div className="h-14 w-full flex items-end justify-center pb-1">
            <div className="w-28 border-b border-dashed border-slate-400" />
          </div>
          <div className="min-w-0">
            <strong className="block text-[10.5px] text-slate-900 font-bold break-words">
              {signatories.receivedByName || "—"}
            </strong>
            <span className="block text-[9px] text-slate-500 break-words">
              {signatories.receivedByRole || "Agent / Customer"}
            </span>
          </div>
        </div>

        {/* ISSUED BY */}
        <div className="flex flex-col justify-between text-center border border-slate-200 rounded-lg p-2.5 bg-slate-50/70 min-h-[112px]">
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Issued by
          </span>
          <div className="h-14 w-full flex items-end justify-center pb-1">
            <div className="w-28 border-b border-dashed border-slate-400" />
          </div>
          <div className="min-w-0">
            <strong className="block text-[10.5px] text-slate-900 font-bold break-words">
              {signatories.issuedByName || "—"}
            </strong>
            <span className="block text-[9px] text-slate-500 break-words">
              {signatories.issuedByRole || "Staff Keuangan & Operasional"}
            </span>
          </div>
        </div>

        {/* APPROVED BY */}
        <div className="flex flex-col justify-between text-center border border-slate-300 rounded-lg p-2.5 bg-slate-50 relative min-h-[112px]">
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#002B8F] block">
            Approved by
          </span>

          <div className="relative h-14 w-full flex items-center justify-center my-0.5">
            {hasStampImg && (
              <img
                src={companyProfile?.stampData || ""}
                alt="Company Stamp"
                data-ledger-stamp="true"
                style={{
                  position: "absolute",
                  maxHeight: "62px",
                  maxWidth: "96px",
                  objectFit: "contain",
                  opacity: 0.85,
                  pointerEvents: "none",
                  zIndex: 0,
                }}
              />
            )}
            {hasSigImg ? (
              <img
                src={companyProfile?.signatureData || ""}
                alt="Company Signature"
                data-ledger-signature="true"
                style={{
                  position: "relative",
                  maxHeight: "50px",
                  maxWidth: "130px",
                  objectFit: "contain",
                  pointerEvents: "none",
                  zIndex: 1,
                }}
              />
            ) : (
              <div className="w-28 border-b border-dashed border-slate-400 mt-auto mb-1 relative z-[1]" />
            )}
          </div>

          <div className="min-w-0">
            <strong className="block text-[10.5px] text-slate-900 font-bold break-words">
              {signatories.approvedByName || "Direksi"}
            </strong>
            <span className="block text-[9px] text-slate-500 break-words">
              {signatories.approvedByRole || "Director / Authorized Signer"}
            </span>
            {(hasSigImg || hasStampImg) && (
              <span className="block text-[7.5px] text-emerald-700 font-bold mt-0.5 tracking-wide">
                {hasSigImg && hasStampImg
                  ? "✓ DIGITALLY SIGNED & OFFICIAL STAMP"
                  : hasSigImg
                    ? "✓ DIGITALLY SIGNED"
                    : "✓ OFFICIAL COMPANY STAMP"}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface LedgerSignatoryControlsProps {
  value: LedgerSignatories;
  onChange: (next: LedgerSignatories) => void;
  onResetAutoSync: () => void;
  hasSignatureAsset?: boolean;
  hasStampAsset?: boolean;
  receivedByHint?: string;
}

export function LedgerSignatoryControls({
  value,
  onChange,
  onResetAutoSync,
  hasSignatureAsset = false,
  hasStampAsset = false,
  receivedByHint = "Auto-sinkron Agent / Customer / Vendor",
}: LedgerSignatoryControlsProps) {
  const updateField = <K extends keyof LedgerSignatories>(
    key: K,
    fieldVal: LedgerSignatories[K]
  ) => {
    onChange({ ...value, [key]: fieldVal });
  };

  return (
    <div className="pt-2 border-t border-slate-100 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
          Otorisasi, Sign &amp; Stamp
        </label>
        <button
          type="button"
          onClick={onResetAutoSync}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#002B8F] hover:text-[#FF5A00] transition"
          title="Sinkronkan ulang nama dari data Agent/Customer, Staff login, dan Direksi"
        >
          <RotateCcw size={11} />
          Auto-Sync
        </button>
      </div>

      {/* Sign & Stamp toggles */}
      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 cursor-pointer hover:border-slate-300 text-[11px] font-semibold text-[#002B8F]">
          <input
            type="checkbox"
            checked={value.showSignature}
            onChange={(e) => updateField("showSignature", e.target.checked)}
            className="accent-[#FF5A00]"
          />
          <PenTool size={12} className="shrink-0 text-slate-500" />
          <span className="truncate">Sign</span>
        </label>
        <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 cursor-pointer hover:border-slate-300 text-[11px] font-semibold text-[#002B8F]">
          <input
            type="checkbox"
            checked={value.showStamp}
            onChange={(e) => updateField("showStamp", e.target.checked)}
            className="accent-[#FF5A00]"
          />
          <Stamp size={12} className="shrink-0 text-slate-500" />
          <span className="truncate">Stamp</span>
        </label>
      </div>
      {(!hasSignatureAsset || !hasStampAsset) && (
        <p className="text-[10px] text-amber-700 leading-snug bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
          {!hasSignatureAsset && !hasStampAsset
            ? "Aset tanda tangan & stempel belum diunggah di Company Profile."
            : !hasSignatureAsset
              ? "Aset tanda tangan belum diunggah di Company Profile."
              : "Aset stempel perusahaan belum diunggah di Company Profile."}
        </p>
      )}

      {/* Editable signatory fields */}
      <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 text-[11px]">
        <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="font-bold text-[#002B8F]">Received by</span>
            <span className="text-[9.5px] text-slate-400 truncate max-w-[120px]" title={receivedByHint}>
              {receivedByHint}
            </span>
          </div>
          <input
            type="text"
            value={value.receivedByName}
            onChange={(e) => updateField("receivedByName", e.target.value)}
            placeholder="Nama Penerima / Agent"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-800 focus:border-[#002B8F] focus:outline-none"
          />
          <input
            type="text"
            value={value.receivedByRole}
            onChange={(e) => updateField("receivedByRole", e.target.value)}
            placeholder="Jabatan / Keterangan"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[10.5px] text-slate-600 focus:border-[#002B8F] focus:outline-none"
          />
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1">
          <span className="block font-bold text-[#002B8F]">Issued by</span>
          <input
            type="text"
            value={value.issuedByName}
            onChange={(e) => updateField("issuedByName", e.target.value)}
            placeholder="Nama Staff"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-800 focus:border-[#002B8F] focus:outline-none"
          />
          <input
            type="text"
            value={value.issuedByRole}
            onChange={(e) => updateField("issuedByRole", e.target.value)}
            placeholder="Jabatan Staff"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[10.5px] text-slate-600 focus:border-[#002B8F] focus:outline-none"
          />
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1">
          <span className="block font-bold text-[#002B8F]">Approved by</span>
          <input
            type="text"
            value={value.approvedByName}
            onChange={(e) => updateField("approvedByName", e.target.value)}
            placeholder="Nama Direksi"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-800 focus:border-[#002B8F] focus:outline-none"
          />
          <input
            type="text"
            value={value.approvedByRole}
            onChange={(e) => updateField("approvedByRole", e.target.value)}
            placeholder="Jabatan Direksi"
            className="w-full min-w-0 rounded border border-slate-200 px-2 py-1 text-[10.5px] text-slate-600 focus:border-[#002B8F] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
