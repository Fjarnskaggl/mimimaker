// Saving files for the person: a download link in the browser, or the
// viewer's save capability inside a claude.ai artifact (plain <a download>
// links are blocked there).

import { h } from '../ui/dom.js';
import { toast } from '../ui/toast.js';

/** Running inside a claude.ai artifact (downloads go through its save capability). */
export const inArtifact = typeof window !== 'undefined' && !!window.claude?.use;
const savesReady = inArtifact ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);

/** Save `data` as a file called `name` (of MIME `type`). */
export async function download(name, data, type) {
  const saver = await savesReady;
  if (saver) {
    try {
      await saver.save({ filename: name, data: new Blob([data], { type }) });
    } catch (err) {
      if (err?.code !== 'declined') toast(`Couldn't save ${name}: ${err?.message || err?.code || 'unavailable here'}.`, 'error');
    }
    return;
  }
  if (inArtifact) { toast('Downloads aren\'t available in this view.', 'error'); return; }
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** A file-name-safe name for a kit. */
export const slug = (s) => (s || 'kit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kit';
