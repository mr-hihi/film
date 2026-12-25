// Remote-control keys for the player page.
// ES5 only: older webOS browsers run an old Chromium.
(function () {
  var KEY_ENTER = 13;
  var KEY_PAUSE = 19;
  var KEY_SPACE = 32;
  var KEY_LEFT = 37;
  var KEY_UP = 38;
  var KEY_RIGHT = 39;
  var KEY_DOWN = 40;
  var KEY_REWIND = 412;
  var KEY_STOP = 413;
  var KEY_PLAY = 415;
  var KEY_FAST_FORWARD = 417;
  var SEEK_SECONDS = 10;
  var HLS_MIME_TYPE = 'application/vnd.apple.mpegurl';
  var LIST_PAGE_AFTER_HASH = /^#((s\/)?([gcl]\/[a-z0-9-]+\/)?(index|p\d+)\.html)$/;

  var video = document.getElementById('v');
  var backLink = document.getElementById('back');
  var infoColumn = backLink.parentNode;
  var playingEpisodeLink = document.querySelector('#eps .on');
  var hlsJsStarted = false;
  // A card links here with its list page after "#", so the way back is the genre and page the viewer left, not page 1.
  var listPage = LIST_PAGE_AFTER_HASH.exec(location.hash);

  function isLinkFocused() {
    return document.activeElement && document.activeElement.tagName === 'A';
  }

  // An episode takes this page's place in history, so the remote's Back key leaves the series
  // instead of stepping back through every episode watched; the list page rides along.
  function openEpisode(episodeUrl) {
    location.replace(episodeUrl + (listPage ? '#' + listPage[1] : ''));
  }

  function play() {
    var started = video.play();
    // A browser may refuse to start playback with sound until a key is pressed; Enter or Play then starts it.
    if (started && started.catch) started.catch(function () {});
  }

  function playThroughHlsJs(playlistUrl) {
    if (hlsJsStarted) return;
    hlsJsStarted = true;
    var hls = new window.Hls();
    hls.loadSource(playlistUrl);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.MANIFEST_PARSED, play);
  }

  function togglePlayback() {
    if (video.paused) play();
    else video.pause();
  }

  function isVideoFullscreen() {
    return (document.fullscreenElement || document.webkitFullscreenElement) === video;
  }

  // Chromium never hides the controls of a focused video. The keys work without the focus: they are heard on the document.
  function dropFocusInFullscreen() {
    if (isVideoFullscreen()) video.blur();
  }

  function focusVideoUnlessFullscreen() {
    video.focus();
    dropFocusInFullscreen();
  }

  function seekBy(seconds) {
    video.currentTime = Math.max(0, video.currentTime + seconds);
  }

  function toWebVtt(subtitleText) {
    var text = subtitleText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (text.indexOf('WEBVTT') === 0) return text;
    // An .srt differs from WebVTT by the missing header and the comma before the milliseconds.
    return 'WEBVTT\n\n' + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }

  function reportSubtitleFailure() {
    var notice = document.createElement('p');
    notice.className = 'facts';
    notice.appendChild(document.createTextNode('Không tải được phụ đề'));
    infoColumn.appendChild(notice);
  }

  function attachSubtitle(subtitleUrl) {
    var request = new XMLHttpRequest();
    request.open('GET', subtitleUrl);
    request.onerror = reportSubtitleFailure;
    request.onload = function () {
      if (request.status < 200 || request.status >= 300) return reportSubtitleFailure();
      var track = document.createElement('track');
      track.kind = 'subtitles';
      track.srclang = 'vi';
      track.label = 'Phụ đề';
      // A blob link is same-origin, so the video needs no CORS mode that its own host might not allow.
      track.src = URL.createObjectURL(new Blob([toWebVtt(request.responseText)], { type: 'text/vtt' }));
      video.appendChild(track);
      track.track.mode = 'showing';
    };
    request.send();
  }

  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;

    if (key === KEY_PLAY) play();
    else if (key === KEY_PAUSE || key === KEY_STOP) video.pause();
    else if (key === KEY_REWIND) seekBy(-SEEK_SECONDS);
    else if (key === KEY_FAST_FORWARD) seekBy(SEEK_SECONDS);
    // On a link, Enter opens it and nav.js moves the arrows between the links of the info column.
    else if (isLinkFocused()) return;
    else if (key === KEY_UP) (playingEpisodeLink || backLink).focus();
    else if (key === KEY_DOWN) focusVideoUnlessFullscreen();
    else if (key === KEY_ENTER) togglePlayback();
    // A focused video, or a focused button of its controls, handles Space itself.
    else if (key === KEY_SPACE && document.activeElement !== video) togglePlayback();
    else if (key === KEY_LEFT) seekBy(-SEEK_SECONDS);
    else if (key === KEY_RIGHT) seekBy(SEEK_SECONDS);
    else return;

    // The built-in video controls, and nav.js, would handle the same key a second time.
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // Runs after nav.js: an arrow it left alone found no link that way, and right of or below the links is the video.
  document.addEventListener('keydown', function (event) {
    var key = event.keyCode;
    if (event.defaultPrevented || !isLinkFocused() || (key !== KEY_RIGHT && key !== KEY_DOWN)) return;
    focusVideoUnlessFullscreen();
    event.preventDefault();
  });

  document.addEventListener('fullscreenchange', focusVideoUnlessFullscreen);
  document.addEventListener('webkitfullscreenchange', focusVideoUnlessFullscreen);
  // A click on the picture gives the video the focus.
  video.addEventListener('click', dropFocusInFullscreen);

  if (listPage) {
    // The movie id after "#" lets the list page put the focus back on this movie's card.
    backLink.href = backLink.getAttribute('data-root') + listPage[1] + '#' + backLink.getAttribute('data-movie');
    backLink.addEventListener('click', function (event) {
      // The list takes this page's place in history, so the remote's Back key does not reopen the movie.
      event.preventDefault();
      location.replace(backLink.href);
    });
  }

  infoColumn.addEventListener('click', function (event) {
    var link = event.target;
    if (link.tagName !== 'A' || link === backLink) return;
    event.preventDefault();
    openEpisode(link.href);
  });

  var nextEpisodeUrl = video.getAttribute('data-next');
  if (nextEpisodeUrl) video.addEventListener('ended', function () { openEpisode(nextEpisodeUrl); });

  var movieUrl = video.getAttribute('src');
  // The page names the player from the movie's "ext", since a link may not end in ".m3u8".
  var isHlsMovie = video.getAttribute('data-player') === 'hls';
  if (isHlsMovie && window.Hls && window.Hls.isSupported()) {
    // A browser that plays HLS itself keeps the plain <video src>: hls.js is heavier on a weak TV.
    // canPlayType alone is no proof: desktop Chrome answers "maybe" and then fails to load the playlist.
    var nativeHlsFailed = video.error || !video.canPlayType(HLS_MIME_TYPE);
    if (nativeHlsFailed) playThroughHlsJs(movieUrl);
    else video.addEventListener('error', function () { playThroughHlsJs(movieUrl); });
  }

  var subtitleUrl = video.getAttribute('data-subtitle');
  if (subtitleUrl) attachSubtitle(subtitleUrl);

  video.focus();
})();
