'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PLAYER_SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'player.js'), 'utf8');
const KEY_ENTER = 13;
const KEY_SPACE = 32;
const KEY_UP = 38;
const KEY_RIGHT = 39;
const KEY_DOWN = 40;

/** Runs player.js on a movie page made of the few elements it touches, and returns what a viewer can do there. */
function openPlayerPage() {
  const body = { tagName: 'BODY' };
  const document = { activeElement: body };

  function makeElement(tagName, attributes = {}) {
    const listeners = [];
    const element = {
      tagName,
      getAttribute: (name) => (name in attributes ? attributes[name] : null),
      addEventListener: (type, listener) => listeners.push({ type, listener }),
      dispatch: (type, event) => listeners.filter((entry) => entry.type === type).forEach((entry) => entry.listener(event)),
      focus: () => { document.activeElement = element; },
      blur: () => { if (document.activeElement === element) document.activeElement = body; },
    };
    return element;
  }

  const video = Object.assign(makeElement('VIDEO', { src: 'https://example.com/a.mp4', 'data-player': 'native' }), {
    paused: false,
    currentTime: 100,
    play: () => { video.paused = false; },
    pause: () => { video.paused = true; },
  });
  const backLink = Object.assign(makeElement('A'), { parentNode: makeElement('DIV') });
  const documentEvents = makeElement('DOCUMENT');
  Object.assign(document, {
    getElementById: (id) => ({ v: video, back: backLink })[id],
    querySelector: () => null,
    addEventListener: documentEvents.addEventListener,
  });

  vm.runInNewContext(PLAYER_SCRIPT, { document, window: {}, location: { hash: '' } });

  return {
    document,
    video,
    backLink,
    clickPicture() {
      video.focus();
      video.dispatch('click', {});
    },
    /** Returns whether player.js took the key, which keeps the browser from handling it. */
    press(keyCode) {
      const event = {
        keyCode,
        defaultPrevented: false,
        preventDefault: () => { event.defaultPrevented = true; },
        stopPropagation: () => {},
      };
      documentEvents.dispatch('keydown', event);
      return event.defaultPrevented;
    },
    setFullscreen(isFullscreen, { elementName = 'fullscreenElement', eventName = 'fullscreenchange' } = {}) {
      document[elementName] = isFullscreen ? video : null;
      documentEvents.dispatch(eventName, {});
    },
  };
}

// Chromium never hides the controls of a focused video, so "not focused" is what lets them fade out.
test('the video has the focus on the page, loses it in fullscreen and gets it back after', () => {
  const page = openPlayerPage();
  assert.equal(page.document.activeElement, page.video);

  page.setFullscreen(true);
  assert.notEqual(page.document.activeElement, page.video);

  page.setFullscreen(false);
  assert.equal(page.document.activeElement, page.video);
});

test('the video loses the focus in the fullscreen of a browser that knows only the prefixed names', () => {
  const page = openPlayerPage();

  page.setFullscreen(true, { elementName: 'webkitFullscreenElement', eventName: 'webkitfullscreenchange' });

  assert.notEqual(page.document.activeElement, page.video);
});

test('a click on the picture leaves the focus on the video, except in fullscreen', () => {
  const page = openPlayerPage();
  page.clickPicture();
  assert.equal(page.document.activeElement, page.video);

  page.setFullscreen(true);
  page.clickPicture();
  assert.notEqual(page.document.activeElement, page.video);
});

test('no arrow key puts the focus back on a fullscreen video', () => {
  const page = openPlayerPage();
  page.setFullscreen(true);

  page.press(KEY_DOWN);
  assert.notEqual(page.document.activeElement, page.video);

  page.press(KEY_UP);
  assert.equal(page.document.activeElement, page.backLink);
  page.press(KEY_DOWN);
  assert.equal(page.document.activeElement.tagName, 'BODY');
});

test('Enter, Space and Right control a fullscreen video that has no focus', () => {
  const page = openPlayerPage();
  page.setFullscreen(true);

  for (const key of [KEY_ENTER, KEY_SPACE]) {
    assert.equal(page.press(key), true);
    assert.equal(page.video.paused, true);
    assert.equal(page.press(key), true);
    assert.equal(page.video.paused, false);
  }
  page.press(KEY_RIGHT);
  assert.equal(page.video.currentTime, 110);
});

test('Space is left to a focused video, which would otherwise pause and resume at once', () => {
  const page = openPlayerPage();

  assert.equal(page.press(KEY_SPACE), false);
  assert.equal(page.video.paused, false);
});
