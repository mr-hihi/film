// Finds movies by title on the search page and draws their cards.
// ES5 only: older webOS browsers run an old Chromium.
(function () {
  var KEY_UP = 38;
  var KEY_DOWN = 40;
  var QUERY_AFTER_HASH = /^#q=(.*)$/;
  var COMBINING_MARKS = /[\u0300-\u036f]/g;
  // Spelled out because the oldest webOS browsers have no String.normalize to take the marks off a letter.
  var UNMARKED_LETTERS = [
    [/[àáảãạăằắẳẵặâầấẩẫậ]/g, 'a'],
    [/[èéẻẽẹêềếểễệ]/g, 'e'],
    [/[ìíỉĩị]/g, 'i'],
    [/[òóỏõọôồốổỗộơờớởỡợ]/g, 'o'],
    [/[ùúủũụưừứửữự]/g, 'u'],
    [/[ỳýỷỹỵ]/g, 'y'],
    [/đ/g, 'd']
  ];

  var searchBox = document.getElementById('search');
  var notice = document.getElementById('notice');
  var results = document.getElementById('results');
  var catalog = JSON.parse(document.getElementById('catalog').textContent);
  var movies = catalog.movies;
  var searchableTitles = [];

  // A TV keyboard types no marks, so a title is matched by its letters alone.
  function withoutMarks(text) {
    var letters = text.toLowerCase().replace(COMBINING_MARKS, '');
    for (var i = 0; i < UNMARKED_LETTERS.length; i++) {
      letters = letters.replace(UNMARKED_LETTERS[i][0], UNMARKED_LETTERS[i][1]);
    }
    return letters;
  }

  function hasEveryWord(searchableTitle, words) {
    for (var i = 0; i < words.length; i++) {
      if (searchableTitle.indexOf(words[i]) === -1) return false;
    }
    return true;
  }

  function addElement(parent, tagName, text) {
    var element = document.createElement(tagName);
    if (text) element.appendChild(document.createTextNode(text));
    return parent.appendChild(element);
  }

  // The card of a list page, as renderCard in lib/site.js writes it.
  function addCard(movie) {
    var card = addElement(results, 'a');
    card.className = 'card';
    card.href = movie.href;

    if (!catalog.showThumbnails) {
      card.appendChild(document.createTextNode(movie.title));
    } else {
      if (movie.thumbnail) {
        var image = addElement(card, 'img');
        image.setAttribute('loading', 'lazy');
        image.width = 180;
        image.height = 270;
        image.alt = '';
        image.src = movie.thumbnail;
      } else {
        addElement(card, 'span');
      }
      addElement(card, 'b', movie.title);
    }

    var hasRating = movie.rating !== undefined;
    var facts = [];
    if (movie.year !== undefined) facts.push(movie.year);
    if (movie.episodeCount !== undefined) facts.push(movie.episodeCount + ' tập');
    if (!hasRating && !facts.length) return;
    var factLine = addElement(card, 'small');
    if (hasRating) addElement(factLine, 'i', '★ ' + movie.rating.toFixed(1));
    factLine.appendChild(document.createTextNode((hasRating && facts.length ? ' · ' : '') + facts.join(' · ')));
  }

  function showMoviesMatching(query) {
    var words = withoutMarks(query).match(/\S+/g) || [];
    var matchCount = 0;
    results.textContent = '';
    for (var i = 0; words.length && i < movies.length; i++) {
      if (!hasEveryWord(searchableTitles[i], words)) continue;
      // A weak TV draws one list page of cards at a time; the count tells the viewer to type more.
      if (matchCount < catalog.maxResults) addCard(movies[i]);
      matchCount++;
    }

    if (!words.length) notice.textContent = '';
    else if (!matchCount) notice.textContent = 'Không tìm thấy phim nào';
    else if (matchCount <= catalog.maxResults) notice.textContent = 'Tìm thấy ' + matchCount + ' phim';
    else {
      notice.textContent = 'Tìm thấy ' + matchCount + ' phim, đang hiện ' + catalog.maxResults + ' phim đầu. Gõ thêm để thu hẹp.';
    }
  }

  function queryInAddress() {
    var query = QUERY_AFTER_HASH.exec(location.hash);
    try {
      return query ? decodeURIComponent(query[1]) : '';
    } catch (malformedQuery) {
      return '';
    }
  }

  for (var i = 0; i < movies.length; i++) searchableTitles.push(withoutMarks(movies[i].title));

  searchBox.addEventListener('input', function () {
    // The query rides after "#", so the remote's Back key returns from a movie to these results.
    location.replace('#q=' + encodeURIComponent(searchBox.value));
    showMoviesMatching(searchBox.value);
  });

  // Taken before nav.js, which goes to the nearest link: above most cards that is a menu link, not the box.
  document.addEventListener('keydown', function (event) {
    var focused = document.activeElement;
    var firstCard = results.firstChild;
    var target = null;
    if (!firstCard) return;
    if (event.keyCode === KEY_DOWN && focused === searchBox) target = firstCard;
    var isInFirstRow = focused.parentNode === results && focused.offsetTop === firstCard.offsetTop;
    if (event.keyCode === KEY_UP && isInFirstRow) target = searchBox;
    if (!target) return;

    target.focus();
    event.preventDefault();
    event.stopPropagation();
  }, true);

  var openedQuery = queryInAddress();
  searchBox.value = openedQuery;
  showMoviesMatching(openedQuery);
  // Back from a movie the viewer goes on from the results; focusing the box would open the TV's keyboard over them.
  (results.firstChild || searchBox).focus();
})();
