// Keeping keyboard focus through a rebuild. The inspector and the Make page
// rebuild their controls with replaceChildren, which drops focus onto <body>
// (where the 3D view's shortcuts would take the next key). keepFocus notes
// what was focused, rebuilds, and focuses the same control in the new content.

const FOCUSABLE = 'button, select, input, textarea, summary, a[href], [tabindex]';
const ATTRS = ['data-select-item', 'data-select-opening', 'data-select-led', 'data-action', 'data-view', 'id', 'aria-label', 'name'];

/** A label's own words, without its control's text (a select's options). */
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();

/** What a control is, in words that stay the same across rebuilds. */
export function focusKey(el) {
  const parts = [el.tagName, el.type || ''];
  for (const a of ATTRS) if (el.hasAttribute(a)) parts.push(`${a}=${el.getAttribute(a)}`);
  const label = el.closest('label');
  if (label) parts.push(`label=${ownText(label)}`);
  if (el.tagName === 'BUTTON' || el.tagName === 'SUMMARY' || el.tagName === 'A') parts.push(`text=${ownText(el) || el.textContent.trim()}`);
  // the section it sits in, by its title (a count beside the title can change)
  const sec = el.closest('details, section');
  const head = sec && (sec.querySelector(':scope > summary') || sec.querySelector(':scope > h3'));
  if (head && head !== el) parts.push(`in=${ownText(head) || head.textContent.trim()}`);
  return parts.join('|');
}

/**
 * Run rebuild(); if focus was inside root before, put it back on the same
 * control (or the one that now stands in its place), else on fallback(), a
 * heading with tabindex=-1, so it never falls to <body>.
 */
export function keepFocus(root, rebuild, fallback) {
  const a = document.activeElement;
  const had = !!root && !!a && a !== document.body && root.contains(a);
  let key = null, nth = 0, caret = null;
  if (had) {
    key = focusKey(a);
    nth = [...root.querySelectorAll(FOCUSABLE)].filter((e) => focusKey(e) === key).indexOf(a);
    try { if (a.selectionStart != null) caret = [a.selectionStart, a.selectionEnd]; } catch { /* no caret */ }
  }
  rebuild();
  if (!had) return;
  const now = document.activeElement;
  if (now && now !== document.body && root.contains(now)) return; // the rebuild kept it, or chose for itself
  let target = a.isConnected && root.contains(a) ? a : null;
  if (!target) {
    const same = [...root.querySelectorAll(FOCUSABLE)].filter((e) => focusKey(e) === key && !e.disabled);
    target = same[Math.max(0, nth)] || same[0] || null;
  }
  target ||= fallback?.() || null;
  if (!target) return;
  target.focus({ preventScroll: true });
  if (caret && target !== a) { try { target.setSelectionRange(...caret); } catch { /* no caret */ } }
}
