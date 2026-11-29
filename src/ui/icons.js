// An icon from the design system as an element (art.js has the SVG markup).

import { frag } from './dom.js';
import { icon } from './art.js';

export const ic = (name) => frag(icon(name));
