export type WorkspaceLayer = "original" | "clean" | "translated" | "mask";

export interface WorkspaceLayerMeta {
  label: string;
  shortLabel: string;
  title: string;
}

export const WORKSPACE_LAYER_LABELS: Record<WorkspaceLayer, WorkspaceLayerMeta> = {
  original: { label: "ต้นฉบับ", shortLabel: "ต้นฉบับ", title: "ต้นฉบับ (Original)" },
  clean: { label: "ภาพคลีน", shortLabel: "คลีน", title: "ภาพคลีน (Clean)" },
  translated: { label: "แปลแล้ว", shortLabel: "แปล", title: "แปลแล้ว (Translated)" },
  mask: { label: "มาสก์", shortLabel: "มาสก์", title: "มาสก์ (Mask)" },
};
