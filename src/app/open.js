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
    // a folder pick gives each file its path inside the folder; a file pick doesn't
    const folder = !!files[0].webkitRelativePath;
    const label = folder ? files[0].webkitRelativePath.split('/')[0] : files[0].name;
    try {
      let entries, single = false;
      if (!folder) {
        const one = new Uint8Array(await files[0].arrayBuffer());
        // a zip by its first bytes (PK), whatever the file is called
        single = !(one[0] === 0x50 && one[1] === 0x4b);
        entries = single ? [{ name: files[0].name, data: one }] : await readZip(one);
      } else {
        // a folder: only kit JSON and the pictures under a pictures/ folder, within limits, so a wrong pick stays quick
        const wanted = files.filter((f) => (/\.json$/i.test(f.name) && f.size <= 20e6)
          || (/\/pictures\/[^/]+\.(png|jpe?g|webp)$/i.test(f.webkitRelativePath) && f.size <= 4e6)).slice(0, 400);
        entries = await Promise.all(wanted.map(async (f) => ({ name: f.webkitRelativePath, data: new Uint8Array(await f.arrayBuffer()) })));
      }
      const { kit: found, missing } = kitFromProjectFiles(entries, { single });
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
