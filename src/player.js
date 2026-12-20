// Remote-control keys for the player page.
// ES5 only: older webOS browsers run an old Chromium.
(function () {
  var KEY_ENTER = 13;
  var KEY_PAUSE = 19;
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

  var video = document.getElementById('v');
  var backLink = document.getElementById('back');
  var hlsJsStarted = false;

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
    var notice = document.createElement('span');
    notice.appendChild(document.createTextNode(' · Không tải được phụ đề'));
    backLink.parentNode.appendChild(notice);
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
    var backLinkFocused = document.activeElement === backLink;

    if (key === KEY_UP) backLink.focus();
    else if (key === KEY_DOWN) video.focus();
    else if (key === KEY_PLAY) play();
    else if (key === KEY_PAUSE || key === KEY_STOP) video.pause();
    else if (key === KEY_REWIND) seekBy(-SEEK_SECONDS);
    else if (key === KEY_FAST_FORWARD) seekBy(SEEK_SECONDS);
    else if (backLinkFocused) return;
    else if (key === KEY_ENTER && video.paused) play();
    else if (key === KEY_ENTER) video.pause();
    else if (key === KEY_LEFT) seekBy(-SEEK_SECONDS);
    else if (key === KEY_RIGHT) seekBy(SEEK_SECONDS);
    else return;

    // The built-in video controls would handle the same key a second time.
    event.preventDefault();
  }, true);

  backLink.addEventListener('click', function (event) {
    var siteOrigin = location.protocol + '//' + location.host + '/';
    var cameFromThisSite = document.referrer.indexOf(siteOrigin) === 0;
    // Going back in history returns to the genre and page the viewer left, not to page 1.
    if (cameFromThisSite) {
      event.preventDefault();
      history.back();
    }
  });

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
