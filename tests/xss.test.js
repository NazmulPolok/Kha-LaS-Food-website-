/* Renders the real front-end scripts with hostile data and inspects the HTML.
   No browser, server or database. Run from the project root: node --test tests/xss.test.js */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAYLOAD = 'x"><i data-pwn>';

// A stand-in for any module or method the script under test does not care about.
const anything = () => new Proxy(function () {}, {
  get: (t, key) => {
    if (key === Symbol.toPrimitive) return () => '';
    if (key === 'then') return undefined;
    if (!(key in t) || key === 'name' || key === 'length') t[key] = anything();
    return t[key];
  },
  apply: () => anything()
});

function sandbox(scripts, { storage = {}, fh = {} } = {}) {
  const elements = new Map();
  const handlers = {};
  const element = () => {
    const children = new Map();
    const el = {
      innerHTML: '', textContent: '', value: '', dataset: {}, style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      querySelector: s => { if (!children.has(s)) children.set(s, element()); return children.get(s); },
      querySelectorAll: () => [],
      addEventListener() {}, setAttribute() {}, appendChild() {}
    };
    el.parentElement = { onclick: null };
    return el;
  };
  const $ = s => { if (!elements.has(s)) elements.set(s, element()); return elements.get(s); };
  const document = {
    readyState: 'complete', querySelector: $, getElementById: id => $('#' + id),
    querySelectorAll: () => [], createElement: element,
    addEventListener: (name, fn) => { handlers[name] = fn; }
  };
  const context = {
    document, console, URLSearchParams,
    location: { hash: '', pathname: '/', search: '' },
    localStorage: { getItem: k => storage[k] || null, setItem() {}, removeItem() {} },
    navigator: {}, history: { replaceState() {} },
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
    addEventListener() {}
  };
  context.window = context;
  context.FH = Object.assign({
    t: (key, fallback) => fallback || key, num: String,
    esc: v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    CATS: { food: ['Biryani'], types: ['Cafe'] }
  }, fh);
  vm.createContext(context);
  for (const name of scripts) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', name), 'utf8'), context);
  }
  return { FH: context.FH, $, handlers };
}

function assertInert(html, where) {
  assert.ok(html.includes('data-pwn'), `${where}: test data was not rendered`);
  assert.ok(!html.includes('<i data-pwn'), `${where}: injected markup reached the page`);
}

const spot = field => Object.assign({
  id: 's1', name: 'Cart', type: 'Cafe', food: ['Biryani'], price: '৳', photos: ['https://example.com/a.jpg'],
  rating: 5, reviews: 0, confirmations: [], about: '', lat: 23.7, lng: 90.4, creator: 'me@example.com'
}, { [field]: field === 'photos' ? [PAYLOAD, PAYLOAD] : PAYLOAD });

for (const field of ['id', 'price', 'photos']) {
  test(`listing list and detail escape ${field}`, () => {
    const s = spot(field);
    const store = { S: { sel: s.id }, filtered: () => [s], get: () => s, on() {}, select() {} };
    const fh = {
      store, auth: anything(), map: anything(), filters: anything(), booking: anything(),
      delivery: anything(), community: anything(), scoreColor: () => '#000', i18n: anything()
    };
    const page = sandbox(['app.js'], { fh });
    page.handlers.DOMContentLoaded();
    assertInert(page.$('#list').innerHTML, 'list');
    if (field === 'price') assertInert(page.$('#detail').innerHTML, 'detail');
  });

  test(`"My spots" escapes ${field}`, () => {
    const s = spot(field);
    const page = sandbox(['spot-modal.js'], { fh: { store: { getUserSpots: () => [s] } } });
    page.FH.spotModal.openMySpots({ email: 'me@example.com' });
    assertInert(page.$('#modal').innerHTML, 'my spots');
  });
}

test('gallery and lightbox escape photos', () => {
  const page = sandbox(['gallery.js']);
  const el = page.$('#spot-gallery');
  page.FH.gallery.mount(spot('photos'), el);
  assertInert(el.innerHTML, 'gallery');
  page.FH.gallery.openLightbox([PAYLOAD, PAYLOAD], 0, 'Cart');
  assertInert(page.$('#modal').innerHTML, 'lightbox');
});

test('photo preview in the edit form escapes photos', () => {
  const page = sandbox(['spot-modal.js'], {
    fh: { auth: { getUser: () => ({ email: 'me@example.com' }), getToken: () => 't' }, mapEngine: anything() }
  });
  page.FH.spotModal.open(spot('photos'));
  assertInert(page.$('#photos-preview-grid').innerHTML, 'preview');
});

test('ad wall does not trust the preset value', () => {
  for (const blockSize of ['1x1', '2x1', '1x2', '2x2']) {
    const bad = { id: 'a1', blockSize, preset: PAYLOAD, headline: 'H', spotName: 'S', status: 'LIVE', expiresAt: Date.now() + 1e6 };
    const page = sandbox(['ad-wall.js'], { storage: { khalas_ads_live: JSON.stringify([bad]) } });
    const html = page.$('#adBentoGrid').innerHTML;
    assert.ok(html.includes('preset-fire'), 'unknown preset should fall back to the default style');
    assert.ok(!html.includes('<i data-pwn'), 'injected markup reached the page');
  }
});
