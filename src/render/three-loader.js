// Loads three.js on demand from the app's own vendor/ folder (UMD →
// window.THREE), so the app stays dependency-free, needs no CDN and works
// offline. The URL is relative to the page, so the app also works from a
// subfolder; publish vendor/ next to the page (see vendor/README.md).
// Anything that goes wrong rejects, and the caller falls back to the SVG view.

export const THREE_VERSION = 'r128';
export const THREE_URL = 'vendor/three/three.min.js';
// Subresource Integrity: the browser refuses the file unless it hashes to this,
// so an altered copy on a host never runs. Same bytes as npm
// three@0.128.0 build/three.min.js; recompute when THREE_URL changes:
//   openssl dgst -sha512 -binary three.min.js | base64
export const THREE_INTEGRITY = 'sha512-dLxUelApnYxpLt6K2iomGngnHO83iUvZytA3YjDUCjT0HDOHKXnVYdf3hU4JjM8uEhxf9nD1/ey98U3t2vZ0qQ==';

let pending = null;

/** Can this browser give us a WebGL context at all? */
export function webglSupported(doc = globalThis.document) {
  try {
    const c = doc.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The hash to check a three.js URL against: the pinned one for THREE_URL.
 * Not from file://, where browsers can't check it (they block the file
 * instead) and the file sits on the person's own disk next to the page. */
export function integrityFor(url, protocol = globalThis.location?.protocol) {
  return url === THREE_URL && protocol !== 'file:' ? THREE_INTEGRITY : '';
}

/** Resolve with the THREE namespace, loading the script once. The pinned hash
 * applies to the default URL only; pass `integrity` with any other URL. */
export function loadThree({ url = THREE_URL, integrity = integrityFor(url), timeout = 20000 } = {}) {
  if (globalThis.THREE?.WebGLRenderer) return Promise.resolve(globalThis.THREE);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    if (integrity) {
      s.integrity = integrity;
      // A hash on another origin's script can only be checked in CORS mode.
      if (new URL(url, location.href).origin !== location.origin) s.crossOrigin = 'anonymous';
    }
    const fail = (err) => { clearTimeout(timer); s.remove(); pending = null; reject(err); };
    const timer = setTimeout(() => fail(new Error('three.js took too long to load')), timeout);
    s.onload = () => {
      clearTimeout(timer);
      if (globalThis.THREE?.WebGLRenderer) resolve(globalThis.THREE);
      else fail(new Error('three.js loaded but did not define THREE'));
    };
    s.onerror = () => fail(new Error(`could not load ${url} (offline, or it failed its integrity check)`));
    document.head.appendChild(s);
  });
  return pending;
}
