// Undo and redo for the app: whole kit states, with a burst of edits (typing
// in a field) recorded as one step, and toasts that undo only their own change.

import { History } from '../history.js';

/**
 * @param getKit   () => the kit on screen
 * @param apply    (state) => put a recorded state (a JSON string) on screen
 * @param onChange () => history moved (update the Undo and Redo buttons)
 * @param toast    (msg, { action: [label, fn] }) => the toast element
 * @param delay    ms of quiet before a burst of edits is recorded
 * @param serialize (kit) => the JSON string a step records (the app leaves the pictures out)
 */
export function createHistory({ getKit, apply, onChange = () => {}, toast, limit = 150, delay = 400, serialize = (k) => JSON.stringify(k) }) {
  const states = new History(limit);
  let timer = null;
  let restoring = false;
  const undoToasts = new Set();

  // A toast's button undoes only its own change: withdraw it once history moves on.
  function withdrawStale() {
    for (const t of undoToasts) {
      if (t.el.isConnected && t.current()) continue;
      t.el.querySelector('button')?.remove();
      undoToasts.delete(t);
    }
  }
  function changed() {
    withdrawStale();
    onChange();
  }
  function commitNow() {
    clearTimeout(timer);
    timer = null;
    states.push(serialize(getKit()));
    changed();
  }
  function scheduleCommit() {
    clearTimeout(timer);
    timer = setTimeout(commitNow, delay); // typing in a field becomes one undo step
  }
  /** Record an edit still waiting to become a step. */
  function flush() { if (timer) commitNow(); }
  function restore(state) {
    if (!state) return;
    restoring = true;
    try { apply(state); } finally { restoring = false; }
    changed();
  }
  const undo = () => { flush(); restore(states.undo()); };
  const redo = () => { flush(); restore(states.redo()); };

  /** A toast that offers to undo the change it reports, and only that change. */
  function undoToast(msg, label = 'Undo') {
    flush();
    const at = states.i, state = states.states[at];
    const current = () => states.i === at && states.states[at] === state;
    const el = toast(msg, { action: [label, () => { flush(); if (current()) undo(); }] });
    undoToasts.add({ el, current });
  }

  return {
    commitNow, scheduleCommit, flush, undo, redo, undoToast,
    get restoring() { return restoring; },
    get pending() { return timer !== null; },
    get canUndo() { return states.canUndo; },
    get canRedo() { return states.canRedo; },
  };
}
