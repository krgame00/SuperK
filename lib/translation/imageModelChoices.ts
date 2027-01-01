// Preserve the production image translation fallback order. The Settings
// picker intersects this list with live discovery and current route health.
// Excluded stale/retired/duplicate IDs:
// - gemini-3-flash (404; live endpoint is gemini-3-flash-preview, verified 2026-11-03 & 2026-12-27)
// - gemini-2.5-pro (404 for new users, verified 2026-11-24)
// - gemini-4-argon (404 for new users, verified 2026-12-27)
// - gemini-3.7-flash, gemini-3.5-flash, gemini-2.5-flash, gemini-3.1-flash-lite-preview
//   (absent from active free-tier quota table or redundant preview alias, verified 2026-12-27)
export const FIXED_IMAGE_MODELS = [
  // Tier 1: High free-tier quota (15 RPM, 500 RPD each = 1,000 RPD)
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  // Tier 2: Active free-tier fallback models (5-10 RPM, 20 RPD each)
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-helium",
  "gemini-3-flash-preview",
  "gemini-2.5-flash-lite",
  "gemini-3.6-flash",
  // Tier 3: Paid-only / 0 free-tier RPD models (kept at tail for manual/billing use)
  "gemini-4-carbon",
  "gemini-3.1-pro-preview",
] as const;

// Tier 3 models have 0 free-tier RPD (paid billing only) — excluded from Auto
// fallback unless explicitly opted in via `allowPaidTier` or `SUPERK_ALLOW_PAID_TIER_AUTO=1` (COST-F01).
export const PAID_ONLY_IMAGE_MODELS: ReadonlySet<string> = new Set([
  "gemini-4-carbon",
  "gemini-3.1-pro-preview",
]);

export function getAutoFallbackImageModels(options?: {
  allowPaidTier?: boolean;
}): string[] {
  const allowPaid =
    options?.allowPaidTier === true ||
    (typeof process !== "undefined" &&
      process.env?.SUPERK_ALLOW_PAID_TIER_AUTO === "1");
  return allowPaid
    ? [...FIXED_IMAGE_MODELS]
    : FIXED_IMAGE_MODELS.filter((id) => !PAID_ONLY_IMAGE_MODELS.has(id));
}

// This fixed fallback remains in Auto for rollback compatibility, but should
// not be recommended as a Manual choice: it failed the real image workload in
// prior verification.
const UNVERIFIED_MANUAL_MODELS = new Set(["gemini-3.6-flash"]);
export const MANUAL_IMAGE_MODEL_IDS: ReadonlySet<string> = new Set(
  FIXED_IMAGE_MODELS.filter((id) => !UNVERIFIED_MANUAL_MODELS.has(id)),
);

export interface GeminiCatalogModelView {
  id: string;
  displayName: string;
  description?: string;
  releaseChannel: "stable" | "preview" | "experimental";
  availabilityCount: number;
  totalKeys: number;
  cooldownKeys: number;
  status: "ready" | "partial_quota" | "quota_cooldown" | "high_demand" | "recovery";
  overloadUntil?: number;
  nextRetryAt?: number;
  recoveryInFlight: boolean;
  compatibility: {
    text: "unverified" | "compatible" | "incompatible";
    image: "unverified" | "compatible" | "incompatible";
  };
}

const UNSTABLE_IMAGE_MODEL_IDS = new Set(["gemini-3.6-flash"]);

export function isUnstableImageModel(modelId: string): boolean {
  return UNSTABLE_IMAGE_MODEL_IDS.has(modelId);
}

export function catalogModelMeta(model: GeminiCatalogModelView): string {
  const tags = [`${model.availabilityCount}/${model.totalKeys} Keys`];
  const healthLabel: Record<GeminiCatalogModelView["status"], string> = {
    ready: "Ready",
    partial_quota: "Quota limited",
    quota_cooldown: "Quota cooldown",
    high_demand: "High demand",
    recovery: "Recovery",
  };
  tags.push(healthLabel[model.status]);
  if (model.releaseChannel !== "stable") tags.push(model.releaseChannel === "preview" ? "Preview" : "Experimental");
  if (isUnstableImageModel(model.id)) tags.push("Experimental / Unstable");
  if (model.compatibility.image === "compatible") tags.push("Compatible");
  else if (model.compatibility.image === "incompatible") tags.push("Incompatible");
  else tags.push("Unverified");
  return tags.join(" · ");
}

