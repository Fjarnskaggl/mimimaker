// Share links: making one for the kit on screen (the Share popover), and
// opening one, from the address at start-up or pasted into an open tab. The
// person's own design always stays one Undo away.

import { normalizeKit } from '../app/kitio.js';
import { decodeKit, kitFromHash, linkSizeNote, shareHash, shareSummary } from '../share.js';
import { h } from '../ui/dom.js';
import { resetZoom } from '../ui/t6.js';
import { openedSharedText } from '../ui/t7.js';
import { toast } from '../ui/toast.js';
import { inArtifact } from '../app/files.js';

const $ = (sel) => document.querySelector(sel);

/**
 * ctx: getKit / setKit (the kit on screen), view, hist (undo history),
 * hadStoredKit (a design of the person's own was saved before this visit),
 * restructured(), closeDrawer(), closePops() and thumbCache.
 */
export function createSharing({ getKit, setKit, view, hist, hadStoredKit, restructured, closeDrawer, closePops, thumbCache }) {
  async function shareLink() {
    closePops();
    const pop = $('#share-pop');
    pop.hidden = false;
    $('#share-url').value = '';
    $('#share-url').placeholder = 'Making link…';
    $('#share-note').textContent = '';
    $('#share-summary').textContent = shareSummary(getKit()); // T7
    pop.querySelector('.share-warn')?.remove();
    const url = location.href.split('#')[0] + await shareHash(getKit());
    const long = linkSizeNote(url.length); // T7: some apps cut long links
    if (long) $('#share-note').after(h('p', { class: 'hint share-warn', role: 'note' }, long));
    $('#share-url').value = url;
    $('#share-url').select();
    try { await navigator.clipboard.writeText(url); $('#share-note').textContent = 'Copied. Anyone with the link gets their own copy of this design.'; } catch {
      $('#share-note').textContent = 'Copy the link above. Anyone with it gets their own copy of this design.';
    }
    if (inArtifact) $('#share-note').textContent += ' Links open in the website version of mimimaker.';
  }

  /**
   * Open the share link in `hash`, if it holds one. The person's own design
   * stays one Undo away (and on the toast's button): opening a link must never
   * lose it. Returns true when the hash held a link.
   */
  async function openSharedHash(hash, { atStart = false } = {}) {
    const shared = kitFromHash(hash);
    if (!shared) return false;
    try { window.history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
    let next;
    try {
      next = normalizeKit(await decodeKit(shared));
    } catch {
      setTimeout(() => toast('That share link is damaged, so your last design was opened instead.', 'error'), 0);
      return true;
    }
    let hadOwn = true;
    if (atStart) {
      // the design that was open before the link: the first undo step, so the
      // link's design can't overwrite it for good
      hadOwn = hadStoredKit;
      if (hadOwn) hist.commitNow();
      setKit(next);
    } else {
      hist.flush();
      setKit(next);
      resetZoom();
      $('#kit-name').value = getKit().name;
      view.sel = null;
      thumbCache.clear();
      closeDrawer();
      restructured();
    }
    const text = openedSharedText(getKit()); // T7
    setTimeout(() => (hadOwn ? hist.undoToast(text, 'Back to mine') : toast(text)), 0);
    return true;
  }

  return { shareLink, openSharedHash };
}
