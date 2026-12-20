# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static, very light movie list for a weak TV browser (LG webOS). The only movie source is one JSON file of links (`data/movies.json`); a script renders it to plain HTML and a small Node server hands the pages to the TV over the LAN. Movies stream from their own hosts — the repo holds no video files. There is no database, no framework and no npm dependency — Node built-ins only. The one vendored browser library is hls.js (`src/hls.light.min.js`).

## Commands

```bash
npm run build    # data/movies.json -> dist/ (npm run update is the same command)
npm run serve    # serve dist/ (port from config.json)
npm run crawl    # motchill list pages -> new movies appended to data/movies.json (-- --pages 2 limits list pages, -- --list <url> picks another list)
npm test         # all tests (node:test)

node --test test/site.test.js                                  # one test file
node --test --test-name-pattern="pager" "test/*.test.js"       # tests matching a name

npx --yes acorn --ecma5 --silent src/nav.js                    # check a browser script is still ES5
```

`build` and `serve` accept `--config <path/to/config.json>`. The folder holding that config file becomes the project root: `data/movies.json` and `dist/` are always resolved beside it. Use this to build and serve a throwaway movie list instead of the real one. A movie that does not fit the format stops the build with a message naming the movie and the field.

There is no lint step. Needs Node 21+ (the test script relies on glob support in `node --test`).

## Architecture

```
data/movies.json (movie list)  --build-->  dist/ (static site)  --serve-->  TV  --plays-->  each movie's own host
```

`scripts/build-site.js` and `scripts/serve.js` are thin entry points; their logic is in `lib/` as functions that take plain data, which is what the tests call.

**Movie list (`data/movies.json`) is the single source of the site, and it is hand-editable.** It is a JSON array; `readCatalog` in `lib/catalog.js` validates it and is the only reader the site uses:

```json
{ "title": "…", "url": "https://…", "ext": "m3u8", "genres": ["…"], "thumbnail": "https://…", "subtitle": "https://…" }
```

- `title`, `url` and `ext` are required; `genres` defaults to none; `thumbnail` and `subtitle` are optional links.
- `readCatalog` returns exactly these fields (trimmed, `ext` lower-cased without a leading dot) and drops any other field.
- File order is display order: there is no date or sorting.

**The player is chosen by `ext`, never by the shape of the link** (`lib/players.js`): `mp4`, `m4v`, `webm`, `mkv` and `mov` use the browser's `<video>`; `m3u8` uses the HLS player. A link without a file extension is normal, so do not infer the player from the URL. Supporting a new kind of source means adding its `ext` to `PLAYER_BY_EXT`; an `ext` that is not listed fails validation.

**Site layout (`lib/site.js`)** — every list is pre-rendered, so filtering by genre and paging are plain links, not JavaScript:

- `index.html`, `p2.html`, … — all movies in file order
- `g/<genre-slug>/index.html`, `g/<genre-slug>/p2.html`, … — one paged list per genre
- `m/<movie-id>.html` — player page: a `<video>` carrying `data-player` (from `ext`) and, when the movie has one, `data-subtitle`; an HLS movie also loads hls.js

Links are relative and built through `pathToSiteRoot`, so a page works from any depth. Movie ids are not stored in the list: they are derived at render time from the title, slugified and de-duplicated. Genres are grouped by slug, so two spellings that slugify the same become one list. A name with no Latin letters or digits has an empty slug; `slugOrHashed` then gives it a prefix plus a hash (of the movie `url`, or of the genre name), because one shared fallback slug would merge every such movie or genre into a single page. `renderSite` returns `[{ path, html }]` and writes nothing; `scripts/build-site.js` wipes `dist/` and writes the result.

**Thumbnails.** The list shows 180×270 image tiles when at least one movie has a `thumbnail` (a movie without one gets a blank tile) and a text-only list when none has. Images are remote links used as they are — nothing is downloaded or resized at build time.

**Subtitles.** `player.js` fetches the `subtitle` link, converts `.srt` to WebVTT when the text does not start with `WEBVTT`, and attaches it as a `<track>` from a blob link. A static `<track>` is not used: it cannot read `.srt`, and a cross-origin one would force a CORS mode on the video that the movie host may not allow. The subtitle host must allow CORS; a failed load adds a notice to the top bar and playback goes on.

**Server (`lib/server.js`)** serves only `dist/`. Every request path goes through `resolveInside` (`lib/safe-path.js`), which is the only guard against path traversal. Responses are `no-cache` with `Last-Modified`, so a rebuilt page reaches the TV without clearing its cache. It has no byte-range support, which is fine because it serves no video.

**Crawler (`scripts/crawl-motchill.js`, parsing in `lib/motchill.js`)** walks a motchill list page by page; for each movie it reads the movie page (title, year, genres) and the watch page (the direct `.m3u8` link), then appends `{ title, url, ext, genres, thumbnail, source }`. `source` is the movie page it came from: a movie whose `source` is already in the catalog is not downloaded again, and one already there by `source` or `url` is never changed. `readCatalog` drops `source`, so the crawler reads and writes the JSON file itself. Series are skipped — a catalog entry is one video; a movie listing "Full" and "Thuyết Minh" is one movie, not a series. The catalog is saved after each list page. The parsing is regex over the site's HTML and breaks when its theme changes; a list page with no movies stops the crawl.

## Constraints that are easy to break

- **Browser scripts in `src/` must stay ES5** (`var`, no arrow functions, no template literals): old webOS browsers run an old Chromium. Run the acorn check above after editing them.
- **CSS must work in that old Chromium too**: no grid, custom properties, flex `gap`, `position: sticky`, `aspect-ratio` or `:focus-visible`. The list uses flex wrap with margins.
- **Pages must work without JavaScript.** Listing, filtering, paging and playback rely on HTML alone; `nav.js` and `player.js` add remote-control keys, the hls.js fallback and subtitles.
- **Keep it light and self-contained**: no external requests, no web fonts, no libraries. Page weight is the main requirement of the project.
- **hls.js is the one exception, and only HLS player pages load it.** `src/hls.light.min.js` is the light build of hls.js 1.7.5 (Apache-2.0), copied unchanged from the npm package's `dist/`; it is 380 KB, so `lib/site.js` adds its `<script>` only when the movie's `ext` is `m3u8`. `player.js` leaves the plain `<video src>` to a browser that plays HLS itself and hands over to hls.js when that fails — `canPlayType` is not enough, because desktop Chrome answers "maybe" and then fails to load the playlist. An upgraded copy must still pass the acorn ES5 check.
- **A new site asset must be added in two places**: `SITE_ASSETS` in `scripts/build-site.js` and in `test/site.test.js`, whose link check fails on any `href`/`src` that does not resolve to a generated page or a listed asset.
- **Text from the movie list goes through `escapeHtml`** before it enters a page, including URLs placed in attributes.

## Conventions

- UI text is Vietnamese; code comments and log messages are English.
- Tests create real temp folders; wrap them in `fs.realpathSync` on macOS before comparing paths.
- Path-traversal tests use raw `http.request`, because `fetch` normalizes `..` before sending.
