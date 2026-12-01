// Room types: complete starter layouts (room, openings, furniture, lights and
// a colour scheme for the papers). All measurements are real-world cm.
//
// Floor items: x = distance from the left wall, y = distance from the back
// wall to the item's back, rot = 0 (facing out), 90 (against the left wall),
// 270 (against the right wall). Wall items: pos = centre along the wall
// (back wall from the left, side walls from the front), elev = centre height.
//
// Items name a piece by id and list only the parameters that differ from
// that piece's defaults; expandKit() fills the rest in, so every kit a room
// type produces is complete. validateRoomType() in src/pieces/rooms.js
// checks every reference (tests run it on all room types).

import { expandItem } from './pieces/rooms.js';
import { DEFAULT_SCALE } from './materials.js';

const lights = (power, leds) => ({ enabled: true, holeDiameter: 3, power, leds });

export const ROOM_TYPES = [
  {
    id: 'reading-nook',
    size: 'standard', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Reading nook',
    blurb: 'Bookshelf, armchair and a glowing floor lamp under an arched window.',
    colors: { paper: '#e8c4bb', card65: '#c9d8e2', card110: '#f3efe4' },
    kit: {
      name: 'Cozy Reading Nook',
      room: { width: 494.4, depth: 439.2, height: 422.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 295, sill: 90, width: 80, height: 120, trim: true },
        { wall: 'right', kind: 'archdoor', pos: 275, sill: 0, width: 85, height: 210, trim: true },
      ],
      items: [
        { type: 'bookshelf', material: 'bass16', x: 30, y: 0, rot: 0 },
        { type: 'armchair', params: { w: 70, d: 65, seat: 40, back: 85, arm: 12, armh: 55 }, material: 'chip15', x: 250, y: 170, rot: 0 },
        { type: 'nightstand', material: 'card110', x: 430, y: 10, rot: 0 },
        { type: 'floorlamp', material: 'card110', x: 365, y: 165, rot: 0 },
        { type: 'rug', params: { w: 150, d: 100 }, material: 'felt', x: 230, y: 170, rot: 0 },
        { type: 'frame', params: { h: 55 }, material: 'card110', wall: 'back', pos: 445, elev: 160 },
      ],
      lighting: lights({ wall: 'back', pos: 461, elev: 25, kind: 'battery' }, [
        { name: 'Wall sconce', mount: 'wall', wall: 'back', pos: 190, elev: 200, color: 'warm', shade: true },
        { name: 'Floor lamp', mount: 'floor', x: 381, y: 181, color: 'warm', height: 146 },
      ]),
    },
  },
  {
    id: 'bedroom',
    size: 'standard', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Cozy bedroom',
    blurb: 'Double bed, bedside tables with reading lights, wardrobe and rug.',
    colors: { paper: '#d9d3ea', card65: '#e9dcc7', card110: '#fbf8f2' },
    kit: {
      name: 'Cozy Bedroom',
      room: { width: 494.4, depth: 439.2, height: 422.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 245, sill: 125, width: 80, height: 80, trim: true },
        { wall: 'right', kind: 'door', pos: 75, sill: 0, width: 85, height: 205, trim: true },
      ],
      items: [
        { type: 'bed', material: 'chip15', x: 175, y: 0, rot: 0 },
        { type: 'nightstand', material: 'chip15', x: 65, y: 0, rot: 0 },
        { type: 'nightstand', material: 'chip15', x: 385, y: 0, rot: 0 },
        { type: 'wardrobe', material: 'bass16', x: 0, y: 320, rot: 90 },
        { type: 'rug', params: { w: 160, shape: 'rect' }, material: 'felt', x: 165, y: 330, rot: 0 },
        { type: 'curtains', params: { h: 110 }, material: 'card110', wall: 'back', pos: 245, elev: 160 },
        { type: 'frame', params: { w: 45, h: 35, border: 4 }, material: 'card110', wall: 'right', pos: 295, elev: 150 },
      ],
      lighting: lights({ wall: 'back', pos: 247, elev: 30, kind: 'battery' }, [
        { name: 'Left reading light', mount: 'wall', wall: 'back', pos: 96, elev: 120, color: 'warm', shade: true },
        { name: 'Right reading light', mount: 'wall', wall: 'back', pos: 397, elev: 120, color: 'warm', shade: true },
      ]),
    },
  },
  {
    id: 'kitchen',
    size: 'standard', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Cottage kitchen',
    blurb: 'Fitted units with sink, stove and fridge, wall cabinets with under-cabinet lights, and a dining table.',
    colors: { paper: '#cfe0cf', card65: '#e7d2b5', card110: '#fbf7ee' },
    kit: {
      name: 'Cottage Kitchen',
      room: { width: 494.4, depth: 439.2, height: 422.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 335, sill: 110, width: 70, height: 60, trim: true },
        { wall: 'right', kind: 'door', pos: 150, sill: 0, width: 80, height: 205, trim: true },
      ],
      items: [
        { type: 'fridge', material: 'chip15', x: 0, y: 0, rot: 0 },
        { type: 'counter', material: 'chip15', x: 125, y: 0, rot: 0 },
        { type: 'sink', material: 'chip15', x: 295, y: 0, rot: 0 },
        { type: 'stove', material: 'chip15', x: 420, y: 0, rot: 0 },
        { type: 'uppercabinet', material: 'chip15', wall: 'back', pos: 180, elev: 190 },
        { type: 'wallshelf', params: { w: 50, h: 50 }, material: 'chip15', wall: 'back', pos: 455, elev: 185 },
        { type: 'table', params: { w: 110, d: 75 }, material: 'bass16', x: 190, y: 300, rot: 0 },
        { type: 'chair', material: 'bass16', x: 80, y: 305, rot: 90 },
        { type: 'chair', material: 'bass16', x: 370, y: 305, rot: 270 },
        { type: 'plant', material: 'card110', x: 15, y: 380, rot: 0 },
      ],
      lighting: lights({ wall: 'back', pos: 46, elev: 25, kind: 'usb' }, [
        { name: 'Under cabinet', mount: 'wall', wall: 'back', pos: 185, elev: 150, color: 'warm' },
        { name: 'Under shelf', mount: 'wall', wall: 'back', pos: 440, elev: 155, color: 'warm' },
      ]),
    },
  },
  {
    id: 'bathroom',
    size: 'compact', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Bathroom',
    blurb: 'Bathtub under a round window, vanity with mirror light, and toilet.',
    colors: { paper: '#cde6ec', card65: '#f1f1ee', card110: '#ffffff' },
    kit: {
      name: 'Seaside Bathroom',
      room: { width: 374.4, depth: 379.2, height: 350.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'round', pos: 325, sill: 140, width: 50, height: 50, trim: true },
        { wall: 'right', kind: 'door', pos: 315, sill: 0, width: 70, height: 200, trim: true },
      ],
      items: [
        { type: 'bathtub', material: 'card110', x: 0, y: 0, rot: 0 },
        { type: 'vanity', material: 'chip15', x: 329.4, y: 250, rot: 270 },
        { type: 'mirror', params: { w: 50 }, material: 'card110', wall: 'right', pos: 100, elev: 150 },
        { type: 'toilet', material: 'card110', x: 0, y: 235, rot: 90 },
        { type: 'rug', params: { w: 80, d: 50, shape: 'rect' }, material: 'felt', x: 165, y: 240, rot: 0 },
        { type: 'plant', params: { w: 20, h: 22, leaf: 50 }, material: 'card110', x: 275, y: 155, rot: 0 },
      ],
      lighting: lights({ wall: 'right', pos: 38, elev: 30, kind: 'battery' }, [
        { name: 'Mirror light', mount: 'wall', wall: 'right', pos: 114, elev: 190, color: 'cool', shade: true },
      ]),
    },
  },
  {
    id: 'cafe',
    size: 'shop', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Little café',
    blurb: 'Counter with stools, display shelving, menu board, café tables and pendant lights.',
    colors: { paper: '#f2dcc2', card65: '#c4a888', card110: '#2f2b28' },
    kit: {
      name: 'Corner Café',
      room: { width: 590.4, depth: 355.2, height: 458.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 200, sill: 100, width: 50, height: 100, trim: true },
        { wall: 'right', kind: 'archdoor', pos: 50, sill: 0, width: 90, height: 215, trim: true },
      ],
      items: [
        { type: 'displayshelf', material: 'bass16', x: 20, y: 0, rot: 0 },
        { type: 'cafecounter', material: 'chip15', x: 385, y: 0, rot: 0 },
        { type: 'chalkboard', params: { w: 100 }, material: 'card110', wall: 'back', pos: 440, elev: 185 },
        { type: 'stool', material: 'chip15', x: 330, y: 115, rot: 0 },
        { type: 'stool', material: 'chip15', x: 445, y: 115, rot: 0 },
        { type: 'cafetable', material: 'bass16', x: 105, y: 245, rot: 0 },
        { type: 'chair', material: 'bass16', x: 10, y: 250, rot: 90 },
        { type: 'cafetable', material: 'bass16', x: 350, y: 245, rot: 0 },
        { type: 'chair', material: 'bass16', x: 455, y: 250, rot: 270 },
        { type: 'plant', params: { leaf: 80 }, material: 'card65', x: 535, y: 145, rot: 0 },
      ],
      lighting: lights({ wall: 'back', pos: 556, elev: 240, kind: 'usb' }, [
        { name: 'Pendant over left table', mount: 'ceiling', x: 134, y: 276, color: 'warm' },
        { name: 'Pendant over right table', mount: 'ceiling', x: 395, y: 276, color: 'warm' },
        { name: 'Counter light', mount: 'ceiling', x: 475, y: 40, color: 'amber' },
      ]),
    },
  },
  {
    id: 'living-room',
    size: 'large', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Living room',
    blurb: 'Sofa, fireplace with a flickering glow, media unit and TV, floor lamp and rug.',
    colors: { paper: '#e6d9c3', card65: '#b9c8b3', card110: '#26262b' },
    kit: {
      name: 'Fireside Living Room',
      room: { width: 578.4, depth: 451.2, height: 446.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 50, sill: 100, width: 50, height: 100, trim: true },
      ],
      items: [
        { type: 'sofa', material: 'chip15', x: 190, y: 0, rot: 0 },
        { type: 'bench', params: { d: 50, h: 42 }, material: 'bass16', x: 240, y: 230, rot: 0 },
        { type: 'fireplace', material: 'chip15', x: 0, y: 165, rot: 90 },
        { type: 'tvstand', material: 'bass16', x: 538.4, y: 165, rot: 270 },
        { type: 'tv', material: 'card110', wall: 'right', pos: 215, elev: 110 },
        { type: 'floorlamp', material: 'card65', x: 485, y: 10, rot: 0 },
        { type: 'rug', params: { w: 220, d: 120, shape: 'rect' }, material: 'felt', x: 180, y: 260, rot: 0 },
        { type: 'frame', params: { w: 60, h: 40, border: 4 }, material: 'card110', wall: 'back', pos: 290, elev: 170 },
      ],
      lighting: lights({ wall: 'back', pos: 546, elev: 25, kind: 'battery' }, [
        { name: 'Fire glow', mount: 'floor', x: 17, y: 226, color: 'amber' },
        { name: 'Floor lamp', mount: 'floor', x: 502, y: 26, color: 'warm', height: 146 },
      ]),
    },
  },
  {
    id: 'library',
    size: 'large', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Library & study',
    blurb: 'Tall bookshelves with a ladder, writing desk, reading armchair and desk lamp.',
    colors: { paper: '#2f4b45', card65: '#a07a58', card110: '#e9dfc9' },
    kit: {
      name: 'Old Library',
      room: { width: 578.4, depth: 451.2, height: 446.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 470, sill: 110, width: 55, height: 100, trim: true },
      ],
      items: [
        { type: 'bookshelf', params: { h: 210, shelves: 4 }, material: 'bass16', x: 0, y: 0, rot: 0 },
        { type: 'bookshelf', params: { h: 210, shelves: 4 }, material: 'bass16', x: 180, y: 0, rot: 0 },
        { type: 'ladder', material: 'bass16', x: 115, y: 80, rot: 0 },
        { type: 'desk', params: { w: 110 }, material: 'bass16', x: 435, y: 0, rot: 0 },
        { type: 'chair', material: 'bass16', x: 440, y: 135, rot: 180 },
        { type: 'armchair', material: 'chip15', x: 35, y: 330, rot: 0 },
        { type: 'rug', params: { w: 120 }, material: 'felt', x: 320, y: 315, rot: 0 },
        { type: 'books', params: { h: 5 }, material: 'card110', x: 520, y: 385, rot: 0 },
        { type: 'frame', params: { h: 30, border: 4 }, material: 'card110', wall: 'left', pos: 225, elev: 170 },
      ],
      lighting: lights({ wall: 'back', pos: 318, elev: 25, kind: 'battery' }, [
        { name: 'Desk lamp', mount: 'wall', wall: 'back', pos: 366, elev: 115, color: 'warm', shade: true },
        { name: 'Reading light', mount: 'wall', wall: 'left', pos: 107, elev: 150, color: 'warm', shade: true },
      ]),
    },
  },
  {
    id: 'studio',
    size: 'standard', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Attic studio',
    blurb: 'Daybed under fairy lights, writing desk, dresser and a wall shelf for plants.',
    colors: { paper: '#f2e2b6', card65: '#d6c09d', card110: '#fffaf0' },
    kit: {
      name: 'Attic Studio',
      room: { width: 494.4, depth: 439.2, height: 422.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 415, sill: 100, width: 60, height: 80, trim: true },
        { wall: 'right', kind: 'door', pos: 55, sill: 0, width: 80, height: 200, trim: true },
      ],
      items: [
        { type: 'bed', params: { w: 90, h: 40, head: 80 }, material: 'chip15', x: 0, y: 349.2, rot: 90 },
        { type: 'dresser', params: { w: 90 }, material: 'bass16', x: 115, y: 0, rot: 0 },
        { type: 'desk', params: { w: 100, d: 55 }, material: 'bass16', x: 375, y: 0, rot: 0 },
        { type: 'chair', material: 'bass16', x: 380, y: 120, rot: 180 },
        { type: 'wallshelf', material: 'bass16', wall: 'back', pos: 160, elev: 165 },
        { type: 'plant', material: 'card65', x: 5, y: 0, rot: 0 },
        { type: 'rug', params: { w: 120, d: 80, shape: 'round' }, material: 'felt', x: 145, y: 145, rot: 0 },
        { type: 'frame', params: { border: 4 }, material: 'card110', wall: 'right', pos: 320, elev: 150 },
      ],
      lighting: lights({ wall: 'back', pos: 33, elev: 25, kind: 'battery' }, [
        { name: 'Desk lamp', mount: 'wall', wall: 'back', pos: 321, elev: 110, color: 'warm', shade: true },
        { name: 'Fairy lights', mount: 'wall', wall: 'left', pos: 82, elev: 120, color: 'warm' },
      ]),
    },
  },
  {
    id: 'bakery',
    size: 'shop', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Corner bakery',
    blurb: 'Bar counter with stools, shop shelving under a header sign, a café table and a planter by the door.',
    colors: { paper: '#f4e3d7', card65: '#d9c2a5', card110: '#fbf6ee' },
    kit: {
      name: 'Corner Bakery',
      room: { width: 590.4, depth: 355.2, height: 458.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'left', kind: 'window', pos: 180, sill: 100, width: 60, height: 100, trim: true },
        { wall: 'right', kind: 'door', pos: 70, sill: 0, width: 85, height: 205, trim: true },
      ],
      items: [
        { type: 'shopshelving', material: 'bass16', x: 20, y: 0, rot: 0 },
        { type: 'barcounter', material: 'chip15', x: 405, y: 0, rot: 0 },
        { type: 'stool', material: 'chip15', x: 340, y: 100, rot: 0 },
        { type: 'stool', material: 'chip15', x: 475, y: 100, rot: 0 },
        { type: 'cafetable', material: 'bass16', x: 100, y: 245, rot: 0 },
        { type: 'chair', material: 'bass16', x: 0, y: 250, rot: 90 },
        { type: 'chair', material: 'bass16', x: 230, y: 250, rot: 270 },
        { type: 'planter', material: 'chip15', x: 415, y: 320, rot: 0 },
        { type: 'littleplant', material: 'card110', x: 550, y: 340, rot: 0 },
        { type: 'sign', material: 'card110', wall: 'back', pos: 435, elev: 190 },
        { type: 'poster', material: 'card110', wall: 'right', pos: 255, elev: 150 },
      ],
      lighting: lights({ wall: 'back', pos: 37, elev: 25, kind: 'usb' }, [
        { name: 'Counter light', mount: 'wall', wall: 'back', pos: 424, elev: 150, color: 'warm', shade: true },
        { name: 'Shelf glow', mount: 'wall', wall: 'left', pos: 296, elev: 200, color: 'amber' },
      ]),
    },
  },
  {
    id: 'music-room',
    size: 'large', // the finished box at 1:24 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Music room',
    blurb: 'Upright piano, a loveseat by the lamp table, a fireplace behind a fire screen, and a wall clock.',
    colors: { paper: '#e7dff0', card65: '#8a6a4c', card110: '#f7f2e8' },
    kit: {
      name: 'Music Room',
      room: { width: 578.4, depth: 451.2, height: 446.4, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 545, sill: 100, width: 50, height: 100, trim: true },
      ],
      items: [
        { type: 'piano', material: 'chip15', x: 50, y: 0, rot: 0 },
        { type: 'loveseat', material: 'chip15', x: 498.4, y: 185, rot: 270 },
        { type: 'lamptable', material: 'bass16', x: 495, y: 10, rot: 0 },
        { type: 'littleplant', params: { kind: 'fern' }, material: 'card110', x: 370, y: 10, rot: 0 },
        { type: 'fireplace', material: 'chip15', x: 0, y: 250, rot: 90 },
        { type: 'firescreen', material: 'card110', x: 85, y: 255, rot: 90 },
        { type: 'rug', params: { w: 160, d: 100, shape: 'rect' }, material: 'felt', x: 155, y: 275, rot: 0 },
        { type: 'wallclock', material: 'card110', wall: 'back', pos: 420, elev: 180 },
        { type: 'poster', params: { shape: 'landscape', w: 60 }, material: 'card110', wall: 'back', pos: 150, elev: 190 },
      ],
      lighting: lights({ wall: 'back', pos: 325, elev: 25, kind: 'battery' }, [
        { name: 'Table lamp', mount: 'floor', x: 517, y: 32, color: 'warm', height: 67, shade: true },
        { name: 'Fire glow', mount: 'floor', x: 17, y: 308, color: 'amber' },
      ]),
    },
  },
];

/** A room type's kit with every item's parameters filled in from the piece defaults. */
export function expandKit(kit) {
  return { ...structuredClone(kit), items: (kit.items || []).map((it) => expandItem(structuredClone(it))) };
}

export const LIBRARY_KIT = expandKit(ROOM_TYPES[0].kit);

/**
 * A copy of `kit` laid out as room type `id`, keeping the machine and materials.
 * The scale becomes the one room types are laid out at, so the box is the
 * standard kit size the room type names (its `size`).
 */
export function applyRoomType(kit, id) {
  const type = ROOM_TYPES.find((r) => r.id === id);
  if (!type) return kit;
  const next = { ...kit, ...expandKit(type.kit) };
  delete next.shell; // a room type is a plain room: a book nook shell would hide it and keep its own size
  next.scale = DEFAULT_SCALE;
  next.roomType = id; // remembered so the room's look survives renames and share links (T6)
  next.materials = kit.materials.map((m) => (type.colors?.[m.id] ? { ...m, color: type.colors[m.id] } : { ...m }));
  return next;
}
