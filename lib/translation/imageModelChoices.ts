// Preserve the production image translation fallback order. The Settings
// picker intersects this list with live discovery and current route health.
// gemini-3-flash is excluded: it 404s against the live API (re-verified
// 2026-11-03) and only burned rotation attempts when reached.
// gemini-2.5-pro is excluded: it 404s for new users ("models/gemini-2.5-pro is no longer
// available to new users", verified 2026-11-24) and only burned rotation attempts.
export const FIXED_IMAGE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-4-hydrogen",
  "gemini-4-argon",
  "gemini-4-carbon",
  "gemini-3.1-pro-preview",
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
] as const;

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

