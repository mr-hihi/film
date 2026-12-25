// Moves focus between links with the remote's arrow keys.
// ES5 only: older webOS browsers run an old Chromium.
(function () {
  var KEY_LEFT = 37;
  var KEY_UP = 38;
  var KEY_RIGHT = 39;
  var KEY_DOWN = 40;
  var SIDEWAYS_PENALTY = 2;
  var MIN_STEP_PX = 1;
  // The search box takes its place among the links, so the arrows reach it and leave it.
  var ARROW_TARGETS = 'a,input';

  function centerOf(box) {
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }

  function firstLinkOnScreen() {
    var links = document.getElementsByTagName('a');
    for (var i = 0; i < links.length; i++) {
      var box = links[i].getBoundingClientRect();
      if (links[i].className === 'card' && box.top >= 0 && box.bottom <= window.innerHeight) return links[i];
    }
    return links[0] || null;
  }

  function nearestLinkTowards(key, focusedLink) {
    var isSidewaysKey = key === KEY_LEFT || key === KEY_RIGHT;
    var fromBox = focusedLink.getBoundingClientRect();
    var from = centerOf(fromBox);
    var links = document.querySelectorAll(ARROW_TARGETS);
    var nearest = null;
    var nearestDistance = Infinity;

    for (var i = 0; i < links.length; i++) {
      if (links[i] === focusedLink) continue;
      var box = links[i].getBoundingClientRect();
      // Left and right stay inside the row, so they never jump to a card of the row above or below.
      var inSameRow = box.bottom > fromBox.top && box.top < fromBox.bottom;
      if (isSidewaysKey && !inSameRow) continue;

      var to = centerOf(box);
      var right = to.x - from.x;
      var down = to.y - from.y;
      var forward = key === KEY_LEFT ? -right : key === KEY_RIGHT ? right : key === KEY_UP ? -down : down;
      var sideways = isSidewaysKey ? down : right;
      if (forward < MIN_STEP_PX) continue;

      var distance = forward + Math.abs(sideways) * SIDEWAYS_PENALTY;
      if (distance < nearestDistance) {
        nearest = links[i];
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (key < KEY_LEFT || key > KEY_DOWN) return;

    var focused = document.activeElement;
    var isOnArrowTarget = focused && (focused.tagName === 'A' || focused.tagName === 'INPUT');
    var target = isOnArrowTarget ? nearestLinkTowards(key, focused) : firstLinkOnScreen();
    // With no link in that direction the key keeps its default: scrolling the page.
    if (!target) return;
    target.focus();
    event.preventDefault();
  });

  // The player page links back with the movie id after "#": the viewer continues from the card they opened.
  var openedMovie = /^#([a-z0-9-]+)$/.exec(location.hash);
  // A language list links to a version of the movie, whose page lies in the movie's own folder.
  var openedCard = openedMovie && document.querySelector(
    'a[href*="m/' + openedMovie[1] + '.html#"],a[href*="m/' + openedMovie[1] + '/"]'
  );
  if (openedCard) {
    openedCard.focus();
    // Focus alone leaves the card at the edge of the screen, with its outline cut off.
    window.scrollBy(0, centerOf(openedCard.getBoundingClientRect()).y - window.innerHeight / 2);
  }
})();
