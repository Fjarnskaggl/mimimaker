// Opening a project from File → Open a file… (the exported zip, that folder
// zipped again, or an older .json kit) or File → Open a folder… (the zip's
// folder after unzipping). The person's design is one Undo away (replaceKit).

import { readZip, kitFromProjectFiles } from './project.js';
import { normalizeKit, NOT_A_KIT } from './kitio.js';
import { unwrapKitFile } from '../share.js';
import { toast } from '../ui/toast.js';

/** ctx: closePops() and replaceKit(kit, message, opts) from the Start view. Returns openProject(input, files). */
export function createProjectOpening({ closePops, replaceKit }) {
  /** Open the project in `files` (picked with `input`): a zip, a .json or a folder's files. */
  async function openProject(input, files) {
    if (!files.length) return;
    closePops();
    const label = files.length === 1 ? files[0].name : (files[0].webkitRelativePath || files[0].name).split('/')[0];
    try {
      let entries;
      const one = files.length === 1 ? new Uint8Array(await files[0].arrayBuffer()) : null;
      // a zip by its first bytes (PK), whatever the file is called
      if (one && one[0] === 0x50 && one[1] === 0x4b) entries = await readZip(one);
      else if (one) entries = [{ name: /\.json$/i.test(files[0].name) ? files[0].name : 'kit.json', data: one }];
      else {
        // a folder: only the files a project can use (kit JSON and pictures), so a big folder stays quick
        const wanted = files.filter((f) => /\.(json|png|jpe?g|webp)$/i.test(f.name));
        entries = await Promise.all(wanted.map(async (f) => ({ name: f.webkitRelativePath || f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      }
      const { kit: found, missing } = kitFromProjectFiles(entries);
      const raw = unwrapKitFile(found); // T7: kits/ files open too
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { toast(NOT_A_KIT, 'error'); input.value = ''; return; }
      // a saved kit is the same room again: it keeps its id, and so its build progress
      replaceKit(normalizeKit(raw), `Opened ${label}.`, { keepId: typeof raw?.id === 'string' && !!raw.id });
      if (missing.length) setTimeout(() => toast(`${missing.length === 1 ? 'A picture was' : `${missing.length} pictures were`} missing (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}), so the stickers that used ${missing.length === 1 ? 'it are' : 'them are'} left off.`, 'error'), 0);
    } catch (err) {
      toast(err?.message === NOT_A_KIT ? NOT_A_KIT : `That couldn't be opened: ${err.message}`, 'error');
    }
    input.value = '';
  }

  return openProject;
}
