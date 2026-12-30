"use client";

import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import {
  getCachedProtectedAssetBlobUrl,
  isProtectedApiPathname,
  resolveProtectedAssetBlobUrl,
} from "@/lib/api-auth";
import { withHhrQrHdParam } from "@/lib/api-fetch";

function needsAuthenticatedBlob(src: string): boolean {
  if (!src || src.startsWith("blob:") || src.startsWith("data:")) return false;
  const qIndex = src.indexOf("?");
  const pathname = qIndex >= 0 ? src.slice(0, qIndex) : src;
  return isProtectedApiPathname(pathname);
}

export interface HhrQrImageProps {
  src?: string | null;
  alt: string;
  /** Requests the verified lossless HD render (`?hd=1`) derived from the original QR pixels. */
  hd?: boolean;
  className?: string;
  dataQrAsset?: number;
  width?: number;
  height?: number;
  onLoad?: () => void;
  onError?: () => void;
  loadingFallback?: ReactNode;
  fallback?: ReactNode;
}

/**
 * Displays an original HHR QR asset without firing unauthenticated `<img>` requests.
 * Protected `/api/hhr/qr/:id/image` URLs are fetched via Firebase Bearer auth and
 * cached as same-origin `blob:` URLs, falling back to the raw original URL if `?hd=1` fails.
 */
export function HhrQrImage({
  src,
  alt,
  hd = true,
  className = "",
  dataQrAsset,
  width,
  height,
  onLoad,
  onError,
  loadingFallback,
  fallback,
}: HhrQrImageProps) {
  const rawSrc = (src ?? "").trim();
  const targetSrc = useMemo(() => {
    if (!rawSrc) return "";
    return hd ? withHhrQrHdParam(rawSrc) : rawSrc;
  }, [rawSrc, hd]);

  const initialResolved = useMemo(() => {
    if (!targetSrc) return null;
    if (!needsAuthenticatedBlob(targetSrc)) return targetSrc;
    return getCachedProtectedAssetBlobUrl(targetSrc);
  }, [targetSrc]);

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(initialResolved);
  const [failed, setFailed] = useState(false);
  const [resolvedFor, setResolvedFor] = useState<string>(initialResolved ? targetSrc : "");

  const imgRef = useRef<HTMLImageElement | null>(null);
  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  const lastReportedRef = useRef<{ src: string; status: "ok" | "err" } | null>(null);

  onLoadRef.current = onLoad;
  onErrorRef.current = onError;

  const reportOk = (key: string) => {
    if (lastReportedRef.current?.src === key && lastReportedRef.current.status === "ok") return;
    lastReportedRef.current = { src: key, status: "ok" };
    onLoadRef.current?.();
  };

  const reportErr = (key: string) => {
    if (lastReportedRef.current?.src === key && lastReportedRef.current.status === "err") return;
    lastReportedRef.current = { src: key, status: "err" };
    onErrorRef.current?.();
  };

  useEffect(() => {
    if (!targetSrc) {
      setResolvedUrl(null);
      setResolvedFor("");
      setFailed(true);
      return;
    }

    if (!needsAuthenticatedBlob(targetSrc)) {
      setResolvedUrl(targetSrc);
      setResolvedFor(targetSrc);
      setFailed(false);
      return;
    }

    const cached = getCachedProtectedAssetBlobUrl(targetSrc);
    if (cached) {
      setResolvedUrl(cached);
      setResolvedFor(targetSrc);
      setFailed(false);
      return;
    }

    let cancelled = false;
    setResolvedUrl(null);
    setResolvedFor("");
    setFailed(false);

    void (async () => {
      let blobUrl = await resolveProtectedAssetBlobUrl(targetSrc);
      if (!blobUrl && hd && rawSrc && rawSrc !== targetSrc) {
        blobUrl = await resolveProtectedAssetBlobUrl(rawSrc);
      }
      if (cancelled) return;
      if (blobUrl) {
        setResolvedUrl(blobUrl);
        setResolvedFor(targetSrc);
        setFailed(false);
      } else {
        setResolvedUrl(null);
        setResolvedFor(targetSrc);
        setFailed(true);
        reportErr(targetSrc);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [targetSrc, rawSrc, hd]);

  // Handle cached blob URLs that finish synchronously before onLoad fires.
  useEffect(() => {
    const el = imgRef.current;
    if (el && resolvedUrl && resolvedFor === targetSrc && el.complete && el.naturalWidth > 0) {
      reportOk(targetSrc);
    }
  }, [resolvedUrl, resolvedFor, targetSrc]);

  if (!rawSrc || (failed && resolvedFor === targetSrc)) {
    return <>{fallback ?? null}</>;
  }

  if (!resolvedUrl || resolvedFor !== targetSrc) {
    if (loadingFallback !== undefined) return <>{loadingFallback}</>;
    return (
      <div
        className={`grid place-items-center bg-white text-slate-400 ${className}`}
        aria-label="Memuat QR asli"
      >
        <Loader2 size={20} className="animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      data-qr-asset={dataQrAsset}
      data-qr-hd={hd ? "true" : undefined}
      src={resolvedUrl}
      alt={alt}
      width={width}
      height={height}
      loading="eager"
      decoding="sync"
      draggable={false}
      className={`hhr-qr-img ${className}`}
      onLoad={() => reportOk(targetSrc)}
      onError={() => {
        setFailed(true);
        setResolvedFor(targetSrc);
        reportErr(targetSrc);
      }}
    />
  );
}
