/**
 * Deterministic BigInt fixed-point decimal arithmetic & currency rounding utilities
 * for TAMIMA multi-currency accounting (Functional: IDR; Supported: IDR, USD, SAR).
 *
 * Avoids IEEE-754 binary floating-point drift (e.g. 0.1 + 0.2 !== 0.3) across
 * rates, fees, FX gain/loss, and double-entry IDR journal balancing.
 */

export const SUPPORTED_CURRENCIES = ["IDR", "USD", "SAR"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const FUNCTIONAL_CURRENCY: SupportedCurrency = "IDR";

export type RoundingMode = "HALF_UP" | "HALF_EVEN";

export interface CurrencyPrecisionRule {
  currency: SupportedCurrency;
  displayDecimals: number;
  accountingDecimals: number;
  defaultRounding: RoundingMode;
}

export const CURRENCY_RULES: Record<SupportedCurrency, CurrencyPrecisionRule> = {
  IDR: {
    currency: "IDR",
    displayDecimals: 0,
    accountingDecimals: 0, // Whole Rupiah functional accounting precision
    defaultRounding: "HALF_UP",
  },
  USD: {
    currency: "USD",
    displayDecimals: 2,
    accountingDecimals: 2,
    defaultRounding: "HALF_UP",
  },
  SAR: {
    currency: "SAR",
    displayDecimals: 2,
    accountingDecimals: 2,
    defaultRounding: "HALF_UP",
  },
};

export const FX_RATE_DECIMALS = 6;

const TEN = BigInt(10);
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);

export type DecimalInput = string | number | bigint;

export interface ParsedDecimal {
  intVal: bigint;
  scale: number;
}

function pow10(exp: number): bigint {
  if (exp <= 0) return ONE;
  return TEN ** BigInt(exp);
}

/**
 * Parses string/number/bigint into exact normalized integer + scale.
 * Accepts standard decimals and scientific notation (e.g. "1e-6").
 */
export function parseDecimal(input: DecimalInput, label = "amount"): ParsedDecimal {
  if (typeof input === "bigint") {
    return { intVal: input, scale: 0 };
  }
  let raw: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new Error(`Invalid finite number for ${label}: ${input}`);
    }
    raw = Object.is(input, -0) ? "0" : String(input);
  } else {
    raw = String(input ?? "").trim().replace(/,/g, "");
  }

  if (!raw) {
    throw new Error(`Empty decimal value for ${label}`);
  }

  // Handle scientific notation safely
  const sciMatch = raw.match(/^([+-]?)(\d+(?:\.\d+)?|\.\d+)[eE]([+-]?\d+)$/);
  if (sciMatch) {
    const sign = sciMatch[1] === "-" ? -ONE : ONE;
    const mantissa = sciMatch[2];
    const exp = Number.parseInt(sciMatch[3], 10);
    const dotIdx = mantissa.indexOf(".");
    const fracLen = dotIdx >= 0 ? mantissa.length - dotIdx - 1 : 0;
    const digits = mantissa.replace(".", "");
    const netScale = fracLen - exp;
    const baseInt = BigInt(digits) * sign;
    if (netScale >= 0) {
      return { intVal: baseInt, scale: netScale };
    }
    return { intVal: baseInt * pow10(-netScale), scale: 0 };
  }

  const stdMatch = raw.match(/^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))$/);
  if (!stdMatch) {
    throw new Error(`Invalid decimal format for ${label}: "${raw}"`);
  }

  const sign = stdMatch[1] === "-" ? -ONE : ONE;
  const intPart = stdMatch[2] || "0";
  const fracPart = stdMatch[3] ?? stdMatch[4] ?? "";
  const combined = `${intPart}${fracPart}`;
  const parsed = BigInt(combined) * sign;
  return {
    intVal: parsed,
    scale: fracPart.length,
  };
}

export function alignDecimals(a: DecimalInput, b: DecimalInput): { aInt: bigint; bInt: bigint; scale: number } {
  const pa = parseDecimal(a);
  const pb = parseDecimal(b);
  const scale = Math.max(pa.scale, pb.scale);
  return {
    aInt: pa.intVal * pow10(scale - pa.scale),
    bInt: pb.intVal * pow10(scale - pb.scale),
    scale,
  };
}

export function formatParsedDecimal(intVal: bigint, scale: number, trimTrailingZeros = false): string {
  if (intVal === ZERO) {
    return scale > 0 && !trimTrailingZeros ? `0.${"0".repeat(scale)}` : "0";
  }
  const neg = intVal < ZERO;
  const absStr = (neg ? -intVal : intVal).toString();
  if (scale === 0) {
    return `${neg ? "-" : ""}${absStr}`;
  }
  const padded = absStr.padStart(scale + 1, "0");
  const whole = padded.slice(0, padded.length - scale);
  let frac = padded.slice(padded.length - scale);
  if (trimTrailingZeros) {
    frac = frac.replace(/0+$/, "");
    if (!frac) return `${neg ? "-" : ""}${whole}`;
  }
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/**
 * Deterministic rounding of integer / pow10(currentScale) to targetScale.
 */
export function roundScaledInt(
  intVal: bigint,
  currentScale: number,
  targetScale: number,
  mode: RoundingMode = "HALF_UP"
): string {
  if (targetScale < 0) {
    throw new Error(`Invalid targetScale: ${targetScale}`);
  }
  if (currentScale === targetScale) {
    return formatParsedDecimal(intVal, targetScale, false);
  }
  if (currentScale < targetScale) {
    const upscaled = intVal * pow10(targetScale - currentScale);
    return formatParsedDecimal(upscaled, targetScale, false);
  }

  const dropDigits = currentScale - targetScale;
  const divisor = pow10(dropDigits);
  const neg = intVal < ZERO;
  const absVal = neg ? -intVal : intVal;
  const quotient = absVal / divisor;
  const remainder = absVal % divisor;
  const half = divisor / TWO;

  let increment = false;
  if (remainder > half) {
    increment = true;
  } else if (remainder === half) {
    if (mode === "HALF_UP") {
      increment = true;
    } else if (mode === "HALF_EVEN") {
      increment = quotient % TWO === ONE;
    }
  }

  const roundedAbs = increment ? quotient + ONE : quotient;
  const signedRounded = neg && roundedAbs !== ZERO ? -roundedAbs : roundedAbs;
  return formatParsedDecimal(signedRounded, targetScale, false);
}

export function roundDecimal(
  input: DecimalInput,
  scale: number,
  mode: RoundingMode = "HALF_UP"
): string {
  const parsed = parseDecimal(input);
  return roundScaledInt(parsed.intVal, parsed.scale, scale, mode);
}

export function addDecimals(a: DecimalInput, b: DecimalInput): string {
  const { aInt, bInt, scale } = alignDecimals(a, b);
  return formatParsedDecimal(aInt + bInt, scale, true);
}

export function subDecimals(a: DecimalInput, b: DecimalInput): string {
  const { aInt, bInt, scale } = alignDecimals(a, b);
  return formatParsedDecimal(aInt - bInt, scale, true);
}

export function mulDecimals(a: DecimalInput, b: DecimalInput): string {
  const pa = parseDecimal(a);
  const pb = parseDecimal(b);
  return formatParsedDecimal(pa.intVal * pb.intVal, pa.scale + pb.scale, true);
}

export function mulAndRound(
  a: DecimalInput,
  b: DecimalInput,
  scale: number,
  mode: RoundingMode = "HALF_UP"
): string {
  const pa = parseDecimal(a);
  const pb = parseDecimal(b);
  return roundScaledInt(pa.intVal * pb.intVal, pa.scale + pb.scale, scale, mode);
}

export function divAndRound(
  numerator: DecimalInput,
  denominator: DecimalInput,
  scale: number,
  mode: RoundingMode = "HALF_UP"
): string {
  const pn = parseDecimal(numerator, "numerator");
  const pd = parseDecimal(denominator, "denominator");
  if (pd.intVal === ZERO) {
    throw new Error("Division by zero in decimal arithmetic");
  }

  const neg = (pn.intVal < ZERO) !== (pd.intVal < ZERO);
  const targetShift = scale + pd.scale - pn.scale;
  let exactNum = pn.intVal;
  let exactDen = pd.intVal;
  if (targetShift >= 0) {
    exactNum = exactNum * pow10(targetShift);
  } else {
    exactDen = exactDen * pow10(-targetShift);
  }
  const absExactNum = exactNum < ZERO ? -exactNum : exactNum;
  const absExactDen = exactDen < ZERO ? -exactDen : exactDen;
  const targetQ = absExactNum / absExactDen;
  const targetR = absExactNum % absExactDen;
  const cmp = targetR * TWO;
  let inc = false;
  if (cmp > absExactDen) {
    inc = true;
  } else if (cmp === absExactDen) {
    inc = mode === "HALF_UP" ? true : targetQ % TWO === ONE;
  }
  const finalAbs = inc ? targetQ + ONE : targetQ;
  const finalSigned = neg && finalAbs !== ZERO ? -finalAbs : finalAbs;
  return formatParsedDecimal(finalSigned, scale, false);
}

export function compareDecimals(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
  const { aInt, bInt } = alignDecimals(a, b);
  if (aInt < bInt) return -1;
  if (aInt > bInt) return 1;
  return 0;
}

export function sumDecimals(values: DecimalInput[]): string {
  let acc = "0";
  for (const v of values) {
    acc = addDecimals(acc, v);
  }
  return acc;
}

export function negateDecimal(a: DecimalInput): string {
  const p = parseDecimal(a);
  return formatParsedDecimal(p.intVal === ZERO ? ZERO : -p.intVal, p.scale, true);
}

export function absDecimal(a: DecimalInput): string {
  const p = parseDecimal(a);
  return formatParsedDecimal(p.intVal < ZERO ? -p.intVal : p.intVal, p.scale, true);
}

export function isSupportedCurrency(value: string): value is SupportedCurrency {
  return value === "IDR" || value === "USD" || value === "SAR";
}

export function normalizeSupportedCurrency(value: unknown, field = "currency"): SupportedCurrency {
  const upper = String(value ?? "").trim().toUpperCase();
  if (!isSupportedCurrency(upper)) {
    throw new Error(`Unsupported currency for ${field}: "${value}". Allowed: IDR, USD, SAR.`);
  }
  return upper;
}

export function roundForCurrency(
  amount: DecimalInput,
  currency: SupportedCurrency,
  mode: RoundingMode = CURRENCY_RULES[currency].defaultRounding,
  scaleOverride?: number
): string {
  const scale = scaleOverride ?? CURRENCY_RULES[currency].accountingDecimals;
  return roundDecimal(amount, scale, mode);
}

export function convertCurrencyToIdr(
  amount: DecimalInput,
  currency: SupportedCurrency,
  rateToIdr: DecimalInput,
  mode: RoundingMode = CURRENCY_RULES.IDR.defaultRounding,
  idrScaleOverride?: number
): string {
  const targetScale = idrScaleOverride ?? CURRENCY_RULES.IDR.accountingDecimals;
  if (currency === "IDR") {
    return roundDecimal(amount, targetScale, mode);
  }
  if (compareDecimals(rateToIdr, "0") <= 0) {
    throw new Error(`Exchange rate to IDR for ${currency} must be strictly positive.`);
  }
  return mulAndRound(amount, rateToIdr, targetScale, mode);
}

/**
 * Formats an exact decimal string to fixed 2-decimal DB numeric representation (e.g. numeric(20, 2)).
 */
export function toDbNumeric2(amount: DecimalInput): string {
  return roundDecimal(amount, 2, "HALF_UP");
}

export function toDbNumeric4(amount: DecimalInput): string {
  return roundDecimal(amount, 4, "HALF_UP");
}

export function toDbRate6(rate: DecimalInput): string {
  return roundDecimal(rate, FX_RATE_DECIMALS, "HALF_UP");
}

export function isDecimalZero(amount: DecimalInput): boolean {
  return parseDecimal(amount).intVal === ZERO;
}

export function assertExactScaleStep(value: DecimalInput, allowedScale: number): boolean {
  const p = parseDecimal(value);
  return p.scale <= allowedScale;
}
