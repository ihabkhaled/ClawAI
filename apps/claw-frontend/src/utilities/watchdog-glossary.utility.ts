import { WATCHDOG_GLOSSARY_ID } from '@/constants/watchdog-attack.constants';

function revealGlossary(node: HTMLDetailsElement): void {
  node.open = true;
  node.scrollIntoView?.({ block: 'start' });
  node.querySelector('summary')?.focus({ preventScroll: true });
}

/** Opens the glossary when it is already on this page (a hash change alone does not open it). */
export function openWatchdogGlossary(): void {
  const node = document.getElementById(WATCHDOG_GLOSSARY_ID);
  if (node instanceof HTMLDetailsElement) {
    revealGlossary(node);
  }
}

/** Ref of the glossary: a help link from another page arrives here after the data has loaded. */
export function openWatchdogGlossaryIfTargeted(node: HTMLDetailsElement | null): void {
  if (node !== null && window.location.hash === `#${WATCHDOG_GLOSSARY_ID}`) {
    revealGlossary(node);
  }
}
