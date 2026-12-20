import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { LRUMap } from "@/lib/lruMap";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import type { SfxMode } from "@/lib/translation/sfxPolicy";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
} from "@/lib/translation/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export interface UseTranslationPageRunnerOptions {
  activePageRef: MutableRefObject<string>;
  allowPreviewModels: boolean;
  applySfxPolicyToBubbles: (bubbles: TranslatedBubble[], mode?: SfxMode) => TranslatedBubble[];
  autoLearnCandidates: (bubbles: TranslatedBubble[]) => void;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  cacheBackgroundOnly: (backgroundUrl: string, pageUrl: string, targetIdentity?: PageTargetIdentity) => Promise<void>;
  cleaningResultsByPageRef: MutableRefObject<Map<string, PageCleaningResult> | undefined>;
  clearPageTranslationFailure: (pageUrl: string) => void;
  completedPagesRef: MutableRefObject<Set<string>>;
  getManualBubblesForPage: (pageUrl: string) => TranslatedBubble[];
  getPageSourceRevision: (pageUrl: string) => string | undefined;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  lastCropOutcomeRef: MutableRefObject<string | undefined>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  pagesRef: MutableRefObject<string[]>;
  preparedSourceFingerprintsRef: MutableRefObject<Map<string, string>>;
  pronounMatrixRef: MutableRefObject<PronounRelation[]>;
  renderAndCacheTranslation: (
    bubbles: TranslatedBubble[],
    backgroundUrl: string,
    pageUrl: string,
    pageIndex: number,
    targetIdentity?: PageTargetIdentity,
    signal?: AbortSignal,
  ) => Promise<void>;
  renderedOutputEvidenceRef: MutableRefObject<Map<string, { url: string; signature: string; backgroundUrl: string }>>;
  runResidueCleanup: (pageUrl: string, bubbles: ReadonlyArray<{ box?: unknown }>) => Promise<void>;
  setPageTranslationFailures: Dispatch<SetStateAction<Record<string, PageTranslationFailure>>>;
  setPageTranslationSuccesses: Dispatch<SetStateAction<Record<string, PageTranslationSuccess>>>;
  setShowTranslate: Dispatch<SetStateAction<boolean>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  sfxModeRef: MutableRefObject<SfxMode>;
  sizeNewTranslatedBubbles: (bubbles: TranslatedBubble[], originalUrl: string, signal?: AbortSignal) => Promise<boolean>;
  sourceLang: string;
  targetLangRef: MutableRefObject<string>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  userApiKey: string;
}
