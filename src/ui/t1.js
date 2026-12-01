// T1 UI: the "Add a piece" library — theme chips, search across all themes,
// a difficulty filter, and a difficulty / part-count line on every card.
// The search box is never re-created while typing, so it keeps focus; only
// the chips and the grid below it are redrawn.

import { THEMES } from '../catalog.js';
import { CUSTOM_THEME } from '../pieces/custom.js';
import { pieceInfo, searchPieces, DIFFICULTY } from '../pieces/meta.js';
import { h as el } from './dom.js';

const state = { query: '', difficulty: 0 };

const CSS = `
.t1-controls { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
.t1-controls input, .t1-controls select { min-width: 0; font-size: 12.5px; }
.t1-meta { display: block; font-size: 10.5px; color: var(--ink-muted, var(--muted)); }
.t1-parts { white-space: nowrap; }
.t1-diff { font-weight: 600; }
.t1-diff-1 { color: var(--success, #1b6c8a); }
.t1-diff-2 { color: var(--warning, #8a5300); }
.t1-diff-3 { color: var(--danger, #b5341b); }
.library .chips[hidden] { display: none; }
.t1-empty { font-size: 12px; color: var(--ink-muted, var(--muted)); margin: 2px 0; grid-column: 1 / -1; }
`;

function ensureStyles() {
  if (document.getElementById('t1-styles')) return;
  const s = document.createElement('style');
  s.id = 't1-styles';
  s.textContent = CSS;
  document.head.append(s);
}


function pieceCard(def, { addPiece, thumb }) {
  const info = pieceInfo(def.id);
  const tags = info.tags.length ? ` — ${info.tags.join(', ')}` : '';
  return el('button', {
    type: 'button', class: 'piece', 'data-piece': def.id, 'data-difficulty': String(info.difficulty || ''),
    title: `Add ${info.label}${tags}`, onclick: () => addPiece(def.id),
  },
  el('span', { class: 'thumb', html: thumb(def.id) }),
  el('span', {}, info.label),
  el('span', { class: 't1-meta' },
    info.difficultyLabel ? el('span', { class: `t1-diff t1-diff-${info.difficulty}` }, info.difficultyLabel) : null,
    info.difficultyLabel ? ' · ' : null,
    el('span', { class: 't1-parts' }, `${info.parts} ${info.parts === 1 ? 'part' : 'parts'}`)));
}

/**
 * The piece library panel.
 *   view      app view state; `view.theme` is read and updated
 *   addPiece  (id) => void, adds a piece to the kit
 *   thumb     (id) => SVG markup for the piece's thumbnail
 *   makePiece () => void, opens the piece builder (the My pieces shelf starts with it)
 */
export function pieceLibrary({ view, addPiece, thumb, makePiece }) {
  ensureStyles();
  // theme filters: toggle buttons in a group (they filter the list, they don't switch panels)
  const chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Piece themes' });
  const grid = el('div', { class: 'piece-grid' });

  const update = () => {
    const searching = state.query.trim() !== '';
    chips.hidden = searching;
    const hadFocus = chips.contains(document.activeElement);
    chips.replaceChildren(...[...THEMES, ...(makePiece ? [CUSTOM_THEME] : [])].map((th) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(view.theme === th),
      onclick: () => { view.theme = th; update(); },
    }, th)));
    // rebuilding the chips mustn't drop keyboard focus: keep it on the one just picked
    if (hadFocus) [...chips.children].find((b) => b.getAttribute('aria-pressed') === 'true')?.focus();
    const difficulty = state.difficulty || undefined;
    const found = searching ? searchPieces(state.query, { difficulty }) : searchPieces('', { theme: view.theme, difficulty });
    const mine = !searching && view.theme === CUSTOM_THEME;
    const make = mine ? [el('button', { type: 'button', class: 'piece piece-new', 'data-action': 'make-piece', title: 'Make your own piece', onclick: makePiece },
      el('span', { class: 'thumb', 'aria-hidden': 'true' }, '+'), el('span', {}, 'Make your own'),
      el('span', { class: 't1-meta' }, 'Your shape, your pictures'))] : [];
    grid.replaceChildren(...make, ...(found.length || mine
      ? found.map((def) => pieceCard(def, { addPiece, thumb }))
      : [el('p', { class: 't1-empty' }, searching ? `No pieces match “${state.query.trim()}”.` : 'No pieces at this difficulty in this theme.')]));
  };

  const search = el('input', {
    id: 't1-piece-search', type: 'search', placeholder: 'Search pieces (sofa, storage, wall…)',
    'aria-label': 'Search pieces', autocomplete: 'off', value: state.query,
    oninput: (e) => { state.query = e.target.value; update(); },
  });
  const diff = el('select', {
    id: 't1-difficulty', 'aria-label': 'Difficulty',
    onchange: (e) => { state.difficulty = Number(e.target.value); update(); },
  }, el('option', { value: '0' }, 'Any level'), ...Object.entries(DIFFICULTY).map(([v, label]) => el('option', { value: v }, label)));
  diff.value = String(state.difficulty);

  update();
  return el('div', { class: 'library' },
    el('strong', { class: 'library-title' }, 'Add a piece'),
    el('div', { class: 't1-controls' }, search, diff),
    chips,
    grid);
}
