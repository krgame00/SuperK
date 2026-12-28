> [!NOTE]
> **Status Update (2026-12-27):** Production implementation of strict target-language gating is complete (`lib/languagePolicy.ts`, `lib/export/reviewGate.ts`, `lib/extension/strictParity.ts`).

# Reject script contamination while preserving explicit human review

The user requires target-language-only translated lettering, including names and sound effects, so strict Thai output supersedes the former Latin-name/SFX exception. Detectable script violations withhold the affected translated point and block translated export for that page; provider approval, dismissal and human acceptance cannot bypass this rule. When lettering is script-compatible but contextual AI review is unavailable, explicit human source-backed verification remains permitted so outages do not prevent all work.

Language identity belongs to the saved page and its verified revision. Changing the next-job language preserves existing results; explicit retranslation changes a saved page's language. Batch processing continues past review findings, but repair, original-image substitution or page exclusion requires explicit selection before export. Source-text remnants are a separate image-review finding and never grant permission to erase additional artwork automatically.

These product decisions were accepted across the design interview on 2026-10-04. The user approved publication of the formal translation and source-remnant specs and their testing seams during to-spec that day. Production implementation is now active as noted above.
