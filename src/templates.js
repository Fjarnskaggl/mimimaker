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

const lights = (power, leds) => ({ enabled: true, holeDiameter: 3, power, leds });

export const ROOM_TYPES = [
  {
    id: 'reading-nook',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Reading nook',
    blurb: 'Bookshelf, armchair and a glowing floor lamp under an arched window.',
    colors: { paper: '#e8c4bb', card65: '#c9d8e2', card110: '#f3efe4' },
    kit: {
      name: 'Cozy Reading Nook',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 168.3, sill: 65.9, width: 80, height: 120, trim: true },
        { wall: 'right', kind: 'archdoor', pos: 133.7, sill: 0, width: 85, height: 210, trim: true },
      ],
      items: [
        { type: 'bookshelf', material: 'bass16', x: 14.3, y: 0, rot: 0 },
        { type: 'armchair', params: { w: 70, d: 65, seat: 40, back: 85, arm: 12, armh: 55 }, material: 'chip15', x: 128.7, y: 72.5, rot: 0 },
        { type: 'nightstand', material: 'card110', x: 234.6, y: 5.2, rot: 0 },
        { type: 'floorlamp', material: 'card110', x: 201.4, y: 77.3, rot: 0 },
        { type: 'rug', params: { w: 150, d: 100 }, material: 'felt', x: 92.8, y: 62.8, rot: 0 },
        { type: 'frame', params: { h: 55 }, material: 'card110', wall: 'back', pos: 251.9, elev: 136.2 },
      ],
      lighting: lights({ wall: 'back', pos: 269.9, elev: 21.5, kind: 'battery' }, [
        { name: 'Wall sconce', mount: 'wall', wall: 'back', pos: 110.9, elev: 195, color: 'warm', shade: true },
        { name: 'Floor lamp', mount: 'floor', x: 218.4, y: 94.3, color: 'warm', height: 146 },
      ]),
    },
  },
  {
    id: 'bedroom',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Cozy bedroom',
    blurb: 'Double bed, bedside tables with reading lights, wardrobe and rug.',
    colors: { paper: '#d9d3ea', card65: '#e9dcc7', card110: '#fbf8f2' },
    kit: {
      name: 'Cozy Bedroom',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 144.6, sill: 99, width: 80, height: 80, trim: true },
        { wall: 'right', kind: 'door', pos: 57.4, sill: 0, width: 85, height: 205, trim: true },
      ],
      items: [
        { type: 'bed', material: 'chip15', x: 74.6, y: 0, rot: 0 },
        { type: 'nightstand', material: 'chip15', x: 27.5, y: 0, rot: 0 },
        { type: 'nightstand', material: 'chip15', x: 215, y: 0, rot: 0 },
        { type: 'wardrobe', material: 'bass16', x: 0, y: 117.8, rot: 90 },
        { type: 'rug', params: { w: 160, shape: 'rect' }, material: 'felt', x: 64.6, y: 127.6, rot: 0 },
        { type: 'curtains', params: { h: 110 }, material: 'card110', wall: 'back', pos: 144.6, elev: 134 },
        { type: 'frame', params: { w: 45, h: 35, border: 4 }, material: 'card110', wall: 'right', pos: 146.4, elev: 128.3 },
      ],
      lighting: lights({ wall: 'back', pos: 144.6, elev: 25.8, kind: 'battery' }, [
        { name: 'Left reading light', mount: 'wall', wall: 'back', pos: 56, elev: 103, color: 'warm', shade: true },
        { name: 'Right reading light', mount: 'wall', wall: 'back', pos: 232.3, elev: 103, color: 'warm', shade: true },
      ]),
    },
  },
  {
    id: 'kitchen',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Cottage kitchen',
    blurb: 'Fitted units with sink, stove and fridge, wall cabinets with under-cabinet lights, and a dining table.',
    colors: { paper: '#cfe0cf', card65: '#e7d2b5', card110: '#fbf7ee' },
    kit: {
      name: 'Cottage Kitchen',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 188.2, sill: 89.7, width: 70, height: 60, trim: true },
        { wall: 'right', kind: 'door', pos: 85.7, sill: 0, width: 80, height: 205, trim: true },
      ],
      items: [
        { type: 'fridge', material: 'chip15', x: 0, y: 0, rot: 0 },
        { type: 'counter', params: { w: 75 }, material: 'chip15', x: 70, y: 0, rot: 0 },
        { type: 'sink', material: 'chip15', x: 145, y: 0, rot: 0 },
        { type: 'stove', material: 'chip15', x: 225, y: 0, rot: 0 },
        { type: 'uppercabinet', material: 'chip15', wall: 'back', pos: 109.7, elev: 160 },
        { type: 'wallshelf', params: { w: 50, h: 50 }, material: 'chip15', wall: 'back', pos: 255.3, elev: 157 },
        { type: 'table', params: { w: 110, d: 75 }, material: 'bass16', x: 89.6, y: 123.2, rot: 0 },
        { type: 'chair', material: 'bass16', x: 44.4, y: 138.9, rot: 90 },
        { type: 'chair', material: 'bass16', x: 199.8, y: 138.9, rot: 270 },
        { type: 'plant', material: 'card110', x: 10, y: 185, rot: 0 },
      ],
      lighting: lights({ wall: 'back', pos: 27.1, elev: 21.5, kind: 'usb' }, [
        { name: 'Under cabinet', mount: 'wall', wall: 'back', pos: 108.5, elev: 128.8, color: 'warm' },
        { name: 'Under shelf', mount: 'wall', wall: 'back', pos: 257.6, elev: 133.1, color: 'warm' },
      ]),
    },
  },
  {
    id: 'bathroom',
    size: 'standard', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Bathroom',
    blurb: 'Bathtub under a round window, vanity with mirror light, and toilet.',
    colors: { paper: '#cde6ec', card65: '#f1f1ee', card110: '#ffffff' },
    kit: {
      name: 'Seaside Bathroom',
      room: { width: 247.2, depth: 219.6, height: 211.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'round', pos: 206.8, sill: 112.4, width: 50, height: 50, trim: true },
        { wall: 'right', kind: 'door', pos: 168, sill: 0, width: 70, height: 200, trim: true },
      ],
      items: [
        { type: 'bathtub', material: 'card110', x: 0, y: 0, rot: 0 },
        { type: 'vanity', material: 'chip15', x: 202.2, y: 116.3, rot: 270 },
        { type: 'mirror', params: { w: 50 }, material: 'card110', wall: 'right', pos: 64.6, elev: 125.8 },
        { type: 'toilet', material: 'card110', x: 0, y: 123.5, rot: 90 },
        { type: 'rug', params: { w: 80, d: 50, shape: 'rect' }, material: 'felt', x: 94, y: 124.4, rot: 0 },
        { type: 'plant', params: { w: 20, h: 22, leaf: 50 }, material: 'card110', x: 171.9, y: 85.4, rot: 0 },
      ],
      lighting: lights({ wall: 'right', pos: 22, elev: 25.3, kind: 'battery' }, [
        { name: 'Mirror light', mount: 'wall', wall: 'right', pos: 65.9, elev: 160.5, color: 'cool', shade: true },
      ]),
    },
  },
  {
    id: 'cafe',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Little café',
    blurb: 'Counter with stools, display shelving, menu board, café tables and pendant lights.',
    colors: { paper: '#f2dcc2', card65: '#c4a888', card110: '#2f2b28' },
    kit: {
      name: 'Corner Café',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 103.7, sill: 72.2, width: 50, height: 100, trim: true },
        { wall: 'right', kind: 'archdoor', pos: 45, sill: 0, width: 75, height: 215, trim: true },
      ],
      items: [
        { type: 'displayshelf', material: 'bass16', x: 8, y: 0, rot: 0 },
        { type: 'cafecounter', material: 'chip15', x: 102.4, y: 0, rot: 0 },
        { type: 'chalkboard', params: { w: 100 }, material: 'card110', wall: 'back', pos: 199.8, elev: 150.5 },
        { type: 'stool', material: 'chip15', x: 150, y: 69.7, rot: 0 },
        { type: 'stool', material: 'chip15', x: 204.2, y: 69.7, rot: 0 },
        { type: 'cafetable', material: 'bass16', x: 45, y: 138, rot: 0 },
        { type: 'chair', material: 'bass16', x: 0, y: 145, rot: 90 },
        { type: 'cafetable', material: 'bass16', x: 152.5, y: 138, rot: 0 },
        { type: 'chair', material: 'bass16', x: 107.5, y: 145, rot: 90 },
        { type: 'plant', params: { leaf: 80 }, material: 'card65', x: 232.5, y: 105, rot: 0 },
      ],
      lighting: lights({ wall: 'back', pos: 272.2, elev: 198.4, kind: 'usb' }, [
        { name: 'Pendant over left table', mount: 'ceiling', x: 75, y: 168, color: 'warm' },
        { name: 'Pendant over right table', mount: 'ceiling', x: 182.5, y: 168, color: 'warm' },
        { name: 'Counter light', mount: 'ceiling', x: 192.4, y: 40, color: 'amber' },
      ]),
    },
  },
  {
    id: 'living-room',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Living room',
    blurb: 'Sofa, fireplace with a flickering glow, media unit and TV, floor lamp and rug.',
    colors: { paper: '#e6d9c3', card65: '#b9c8b3', card110: '#26262b' },
    kit: {
      name: 'Fireside Living Room',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 39.2, sill: 76.7, width: 50, height: 100, trim: true },
      ],
      items: [
        { type: 'sofa', material: 'chip15', x: 44.6, y: 0, rot: 0 },
        { type: 'bench', params: { d: 50, h: 42 }, material: 'bass16', x: 94.6, y: 100.3, rot: 0 },
        { type: 'fireplace', material: 'chip15', x: 0, y: 52.8, rot: 90 },
        { type: 'tvstand', material: 'bass16', x: 249.2, y: 41.2, rot: 270 },
        { type: 'tv', material: 'card110', wall: 'right', pos: 108.9, elev: 95.3 },
        { type: 'floorlamp', material: 'card65', x: 245, y: 5, rot: 0 },
        { type: 'rug', params: { w: 220, d: 120, shape: 'rect' }, material: 'felt', x: 34.6, y: 83, rot: 0 },
        { type: 'frame', params: { w: 60, h: 40, border: 4 }, material: 'card110', wall: 'back', pos: 144.6, elev: 144.9 },
      ],
      lighting: lights({ wall: 'back', pos: 273.1, elev: 21.5, kind: 'battery' }, [
        { name: 'Fire glow', mount: 'floor', x: 17, y: 112.8, color: 'amber' },
        { name: 'Floor lamp', mount: 'floor', x: 262, y: 22, color: 'warm', height: 146 },
      ]),
    },
  },
  {
    id: 'library',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Library & study',
    blurb: 'Tall bookshelves with a ladder, writing desk, reading armchair and desk lamp.',
    colors: { paper: '#2f4b45', card65: '#a07a58', card110: '#e9dfc9' },
    kit: {
      name: 'Old Library',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 222.8, sill: 79.3, width: 55, height: 100, trim: true },
      ],
      items: [
        { type: 'bookshelf', params: { h: 210, shelves: 4 }, material: 'bass16', x: 0, y: 0, rot: 0 },
        { type: 'bookshelf', params: { h: 210, shelves: 4 }, material: 'bass16', x: 80, y: 0, rot: 0 },
        { type: 'ladder', material: 'bass16', x: 52.5, y: 30, rot: 0 },
        { type: 'desk', params: { w: 110 }, material: 'bass16', x: 166.9, y: 0, rot: 0 },
        { type: 'chair', material: 'bass16', x: 201.1, y: 60.2, rot: 180 },
        { type: 'armchair', material: 'chip15', x: 15, y: 130, rot: 0 },
        { type: 'rug', params: { w: 120 }, material: 'felt', x: 117.5, y: 117.5, rot: 0 },
        { type: 'books', params: { h: 5 }, material: 'card110', x: 244.8, y: 182.1, rot: 0 },
        { type: 'frame', params: { h: 30, border: 4 }, material: 'card110', wall: 'left', pos: 112.8, elev: 139.8 },
      ],
      lighting: lights({ wall: 'back', pos: 159.1, elev: 20.7, kind: 'battery' }, [
        { name: 'Desk lamp', mount: 'wall', wall: 'back', pos: 183.2, elev: 95.1, color: 'warm', shade: true },
        { name: 'Reading light', mount: 'wall', wall: 'left', pos: 53.6, elev: 124, color: 'warm', shade: true },
      ]),
    },
  },
  {
    id: 'studio',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Attic studio',
    blurb: 'Daybed under fairy lights, writing desk, dresser and a wall shelf for plants.',
    colors: { paper: '#f2e2b6', card65: '#d6c09d', card110: '#fffaf0' },
    kit: {
      name: 'Attic Studio',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'window', pos: 230.4, sill: 84.1, width: 60, height: 80, trim: true },
        { wall: 'right', kind: 'door', pos: 49.5, sill: 0, width: 80, height: 200, trim: true },
      ],
      items: [
        { type: 'bed', params: { w: 90, h: 40, head: 80 }, material: 'chip15', x: 0, y: 135.6, rot: 90 },
        { type: 'dresser', params: { w: 90 }, material: 'bass16', x: 56.9, y: 0, rot: 0 },
        { type: 'desk', params: { w: 100, d: 55 }, material: 'bass16', x: 179.7, y: 0, rot: 0 },
        { type: 'chair', material: 'bass16', x: 207.8, y: 55.6, rot: 180 },
        { type: 'wallshelf', material: 'bass16', wall: 'back', pos: 101.8, elev: 146 },
        { type: 'plant', material: 'card65', x: 2.5, y: 0, rot: 0 },
        { type: 'rug', params: { w: 120, d: 80, shape: 'round' }, material: 'felt', x: 65.8, y: 48.4, rot: 0 },
        { type: 'frame', params: { border: 4 }, material: 'card110', wall: 'right', pos: 159.2, elev: 133.3 },
      ],
      lighting: lights({ wall: 'back', pos: 19.3, elev: 22.3, kind: 'battery' }, [
        { name: 'Desk lamp', mount: 'wall', wall: 'back', pos: 188, elev: 98.2, color: 'warm', shade: true },
        { name: 'Fairy lights', mount: 'wall', wall: 'left', pos: 42.3, elev: 107.1, color: 'warm' },
      ]),
    },
  },
  {
    id: 'bakery',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Corner bakery',
    blurb: 'Bar counter with stools, shop shelving under a header sign, a café table and a planter by the door.',
    colors: { paper: '#f4e3d7', card65: '#d9c2a5', card110: '#fbf6ee' },
    kit: {
      name: 'Corner Bakery',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'left', kind: 'window', pos: 112.8, sill: 76.7, width: 60, height: 100, trim: true },
        { wall: 'right', kind: 'door', pos: 58.8, sill: 0, width: 85, height: 205, trim: true },
      ],
      items: [
        { type: 'shopshelving', material: 'bass16', x: 8.6, y: 0, rot: 0 },
        { type: 'barcounter', material: 'chip15', x: 121.1, y: 0, rot: 0 },
        { type: 'stool', material: 'chip15', x: 156.1, y: 60.4, rot: 0 },
        { type: 'stool', material: 'chip15', x: 218.5, y: 60.4, rot: 0 },
        { type: 'cafetable', material: 'bass16', x: 44.1, y: 138, rot: 0 },
        { type: 'chair', material: 'bass16', x: 0, y: 92.5, rot: 90 },
        { type: 'chair', material: 'bass16', x: 105, y: 145, rot: 270 },
        { type: 'planter', material: 'chip15', x: 165, y: 190, rot: 0 },
        { type: 'littleplant', material: 'card110', x: 260.6, y: 210.9, rot: 0 },
        { type: 'sign', material: 'card110', wall: 'back', pos: 206.9, elev: 162.6 },
        { type: 'poster', material: 'card110', wall: 'right', pos: 159.2, elev: 128 },
      ],
      lighting: lights({ wall: 'back', pos: 18.1, elev: 21.5, kind: 'usb' }, [
        { name: 'Counter light', mount: 'wall', wall: 'back', pos: 207.9, elev: 128.8, color: 'warm', shade: true },
        { name: 'Shelf glow', mount: 'wall', wall: 'left', pos: 188, elev: 171.7, color: 'amber' },
      ]),
    },
  },
  {
    id: 'music-room',
    size: 'large', // the finished box at 1:12 is this standard kit size (ROOM_PRESETS in roomsizes.js)
    name: 'Music room',
    blurb: 'Upright piano, a loveseat by the lamp table, a fireplace behind a fire screen, and a wall clock.',
    colors: { paper: '#e7dff0', card65: '#8a6a4c', card110: '#f7f2e8' },
    kit: {
      name: 'Music Room',
      room: { width: 289.2, depth: 225.6, height: 223.2, ceiling: true, material: 'chip2', wallpaper: { enabled: true, material: 'paper' }, floor: { enabled: true, material: 'card65' }, trimMaterial: 'card110' },
      openings: [
        { wall: 'back', kind: 'arch', pos: 259.2, sill: 76.7, width: 50, height: 100, trim: true },
      ],
      items: [
        { type: 'piano', material: 'chip15', x: 16.5, y: 0, rot: 0 },
        { type: 'loveseat', material: 'chip15', x: 209.2, y: 51.4, rot: 270 },
        { type: 'lamptable', material: 'bass16', x: 226.4, y: 4.6, rot: 0 },
        { type: 'littleplant', params: { kind: 'fern' }, material: 'card110', x: 179.7, y: 4.7, rot: 0 },
        { type: 'fireplace', material: 'chip15', x: 0, y: 79.2, rot: 90 },
        { type: 'firescreen', material: 'card110', x: 40.4, y: 100.1, rot: 90 },
        { type: 'rug', params: { w: 160, d: 100, shape: 'rect' }, material: 'felt', x: 48.4, y: 98.7, rot: 0 },
        { type: 'wallclock', material: 'card110', wall: 'back', pos: 207.2, elev: 153.6 },
        { type: 'poster', params: { shape: 'landscape', w: 60 }, material: 'card110', wall: 'back', pos: 82.9, elev: 161.5 },
      ],
      lighting: lights({ wall: 'back', pos: 162.7, elev: 21.5, kind: 'battery' }, [
        { name: 'Table lamp', mount: 'floor', x: 248.4, y: 26.6, color: 'warm', height: 67, shade: true },
        { name: 'Fire glow', mount: 'floor', x: 17, y: 139.2, color: 'amber' },
      ]),
    },
  },
];

/** A room type's kit with every item's parameters filled in from the piece defaults. */
export function expandKit(kit) {
  return { ...structuredClone(kit), items: (kit.items || []).map((it) => expandItem(structuredClone(it))) };
}

export const LIBRARY_KIT = expandKit(ROOM_TYPES[0].kit);

/** A copy of `kit` laid out as room type `id`, keeping the scale, machine and materials. */
export function applyRoomType(kit, id) {
  const type = ROOM_TYPES.find((r) => r.id === id);
  if (!type) return kit;
  const next = { ...kit, ...expandKit(type.kit) };
  delete next.shell; // a room type is a plain room: a book nook shell would hide it and keep its own size
  next.roomType = id; // remembered so the room's look survives renames and share links (T6)
  next.materials = kit.materials.map((m) => (type.colors?.[m.id] ? { ...m, color: type.colors[m.id] } : { ...m }));
  return next;
}
