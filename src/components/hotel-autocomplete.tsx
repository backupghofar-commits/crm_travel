"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, MapPin } from "lucide-react";
import {
  DEFAULT_HOTEL_MASTER,
  normalizeHotelCity,
  type HotelMasterItem,
} from "@/lib/hotel-master";
import { AnimatedDropdown } from "@/components/motion-primitives";

export interface HotelAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSelectHotel?: (hotel: HotelMasterItem) => void;
  hotels?: HotelMasterItem[];
  cityHint?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function HotelAutocomplete({
  value,
  onChange,
  onSelectHotel,
  hotels,
  cityHint,
  placeholder = "Ketik atau pilih nama hotel...",
  required = false,
  disabled = false,
  ariaLabel = "Nama Hotel",
  className = "",
  style,
}: HotelAutocompleteProps) {
  const listId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const justFocusedByMouseRef = useRef(false);
  const hasEditedQueryRef = useRef(false);

  const [isOpen, setIsOpen] = useState(false);
  const [hasEditedQuery, setHasEditedQuery] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);

  const masterList = useMemo(
    () => (hotels && hotels.length > 0 ? hotels : DEFAULT_HOTEL_MASTER),
    [hotels]
  );

  const preferredCity = useMemo(() => {
    if (!cityHint || !cityHint.trim()) return "";
    return normalizeHotelCity(cityHint);
  }, [cityHint]);

  const filteredOptions = useMemo(() => {
    const query = hasEditedQuery ? value.trim().toLowerCase() : "";
    const tokens = query.split(/\s+/).filter(Boolean);

    const matchesQuery = (item: HotelMasterItem) => {
      if (tokens.length === 0) return true;
      const haystack = `${item.name} ${item.city} ${item.area || ""} ${item.distance || ""}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    };

    const allMatched = masterList.filter(matchesQuery);
    if (!preferredCity) {
      return allMatched;
    }

    const cityMatched = allMatched.filter(
      (h) => normalizeHotelCity(h.city, h.name).toLowerCase() === preferredCity.toLowerCase()
    );
    const otherMatched = allMatched.filter(
      (h) => normalizeHotelCity(h.city, h.name).toLowerCase() !== preferredCity.toLowerCase()
    );

    if (!hasEditedQuery) {
      return cityMatched.length > 0 ? cityMatched : allMatched;
    }
    return [...cityMatched, ...otherMatched];
  }, [masterList, preferredCity, hasEditedQuery, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setHasEditedQuery(false);
        hasEditedQueryRef.current = false;
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-hotel-idx="${highlightIndex}"]`
    );
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [highlightIndex, isOpen]);

  const selectHotel = (hotel: HotelMasterItem) => {
    onChange(hotel.name);
    if (onSelectHotel) onSelectHotel(hotel);
    setIsOpen(false);
    setHasEditedQuery(false);
    hasEditedQueryRef.current = false;
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    input.select();
    setHasEditedQuery(false);
    hasEditedQueryRef.current = false;
    setIsOpen(true);

    const exactIdx = filteredOptions.findIndex(
      (h) => h.name.toLowerCase() === value.trim().toLowerCase()
    );
    setHighlightIndex(exactIdx >= 0 ? exactIdx : 0);
  };

  const handleMouseDown = () => {
    if (document.activeElement !== inputRef.current) {
      justFocusedByMouseRef.current = true;
    } else if (!hasEditedQueryRef.current && inputRef.current) {
      // Allow single-click re-selecting entire contents before typing begins
      justFocusedByMouseRef.current = true;
      inputRef.current.select();
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
    if (justFocusedByMouseRef.current) {
      e.preventDefault();
      justFocusedByMouseRef.current = false;
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    hasEditedQueryRef.current = true;
    setHasEditedQuery(true);
    setIsOpen(true);
    setHighlightIndex(0);
    onChange(nextVal);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightIndex(0);
        return;
      }
      if (filteredOptions.length > 0) {
        setHighlightIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightIndex(Math.max(0, filteredOptions.length - 1));
        return;
      }
      if (filteredOptions.length > 0) {
        setHighlightIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === "Enter") {
      if (isOpen && filteredOptions.length > 0 && filteredOptions[highlightIndex]) {
        e.preventDefault();
        selectHotel(filteredOptions[highlightIndex]);
      }
    } else if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
    } else if (e.key === "Tab") {
      setIsOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: "relative", width: "100%" }}
    >
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            isOpen && filteredOptions[highlightIndex]
              ? `${listId}-opt-${highlightIndex}`
              : undefined
          }
          autoComplete="off"
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onFocus={handleFocus}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            setIsOpen(false);
            setHasEditedQuery(false);
            hasEditedQueryRef.current = false;
          }}
          style={{
            width: "100%",
            paddingRight: "28px",
            ...style,
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Toggle daftar hotel"
          onMouseDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            if (isOpen) {
              setIsOpen(false);
            } else {
              inputRef.current?.focus();
              inputRef.current?.select();
              setHasEditedQuery(false);
              hasEditedQueryRef.current = false;
              setIsOpen(true);
            }
          }}
          style={{
            position: "absolute",
            right: "6px",
            top: "50%",
            transform: "translateY(-50%)",
            border: "none",
            background: "transparent",
            color: "#64748B",
            cursor: disabled ? "not-allowed" : "pointer",
            display: "grid",
            placeItems: "center",
            padding: "2px",
          }}
        >
          <ChevronDown
            size={14}
            style={{
              transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </button>
      </div>

      <AnimatedDropdown open={isOpen && !disabled}>
        <div
          id={listId}
          ref={listRef}
          role="listbox"
          data-lenis-prevent
          className="no-lenis"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: "calc(100% + 4px)",
            zIndex: 80,
            background: "#FFFFFF",
            border: "1px solid #CBD5E1",
            borderRadius: "8px",
            boxShadow: "0 16px 32px -12px rgba(11, 31, 58, 0.22)",
            maxHeight: "240px",
            overflowY: "auto",
            overscrollBehavior: "contain",
          }}
        >
          <div
            style={{
              padding: "6px 10px",
              fontSize: "10px",
              fontWeight: 700,
              color: "#64748B",
              background: "#F8FAFC",
              borderBottom: "1px solid #E2E8F0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>
              {preferredCity ? `Master Hotel · ${preferredCity}` : "Master Data Hotel"}
            </span>
            <span>{filteredOptions.length} opsi · ↑↓ Enter</span>
          </div>

          {filteredOptions.length > 0 ? (
            filteredOptions.map((item, idx) => {
              const isHighlighted = idx === highlightIndex;
              const isSelected = item.name.toLowerCase() === value.trim().toLowerCase();
              const isDifferentCity =
                preferredCity &&
                normalizeHotelCity(item.city, item.name).toLowerCase() !==
                  preferredCity.toLowerCase();

              return (
                <button
                  key={`${item.id}-${idx}`}
                  id={`${listId}-opt-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  data-hotel-idx={idx}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectHotel(item);
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "8px",
                    padding: "8px 10px",
                    border: "none",
                    borderBottom:
                      idx === filteredOptions.length - 1 ? "none" : "1px solid #F1F5F9",
                    background: isHighlighted
                      ? "#EFF6FF"
                      : isSelected
                      ? "#F8FAFC"
                      : "#FFFFFF",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "12px",
                        fontWeight: isHighlighted || isSelected ? 700 : 600,
                        color: "#002B8F",
                      }}
                    >
                      <Building2
                        size={12}
                        style={{
                          flexShrink: 0,
                          color: isHighlighted ? "#1D4ED8" : "#64748B",
                        }}
                      />
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.name}
                      </span>
                    </div>
                    {(item.area || item.distance || item.stars) && (
                      <div
                        style={{
                          fontSize: "10.5px",
                          color: "#64748B",
                          marginTop: "2px",
                          paddingLeft: "18px",
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        {item.stars ? <span>★ {item.stars}</span> : null}
                        {item.stars && (item.distance || item.area) ? (
                          <span aria-hidden="true">·</span>
                        ) : null}
                        {item.distance ? <span>{item.distance}</span> : null}
                        {item.distance && item.area ? (
                          <span aria-hidden="true">·</span>
                        ) : null}
                        {item.area ? <span>{item.area}</span> : null}
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 700,
                      color: isDifferentCity ? "#B45309" : "#475569",
                      whiteSpace: "nowrap",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "3px",
                      marginTop: "2px",
                    }}
                  >
                    <MapPin size={10} />
                    {item.city}
                  </span>
                </button>
              );
            })
          ) : (
            <div
              style={{
                padding: "12px 10px",
                fontSize: "11.5px",
                color: "#64748B",
                textAlign: "center",
              }}
            >
              Tidak ada hotel cocok di master data — tekan Enter atau lanjut ketik nama kustom.
            </div>
          )}
        </div>
      </AnimatedDropdown>
    </div>
  );
}
