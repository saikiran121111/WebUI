/**
 * Composer draft prefill (V7 true-home quiet-actions).
 *
 * Document-event handoff in the same shape as RUKE_OPEN_ANNOTATION_EVENT:
 * the landing's suggestion chips post a template prompt, whichever hero
 * composer is mounted adopts it and focuses. Frontend-only — nothing is
 * sent or persisted here.
 */
export const RUKE_COMPOSER_PREFILL_EVENT = "ruke:composer-prefill";

/** Hand a template prompt to the mounted hero composer. */
export function prefillComposer(text: string): void {
  document.dispatchEvent(new CustomEvent(RUKE_COMPOSER_PREFILL_EVENT, { detail: { text } }));
}