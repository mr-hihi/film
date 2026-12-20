# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A static, very light movie list for a weak TV browser (LG webOS). The only sources are two JSON files of links, movies in `data/movies.json` and series in `data/series.json`; a script renders them to plain HTML and a small Node server hands the pages to the TV over the LAN. Movies stream from their own hosts — the repo holds no video files. There is no database, no framework and no npm dependency — Node built-ins only. The one vendored browser library is hls.js (`src/hls.light.min.js`).

## Commands

```bash
npm run build    # data/movies.json + data/series.json -> dist/ (npm run update is the same command)
npm run serve    # serve dist/ (port from config.json)
npm run crawl    # motchill's movie list -> new movies appended to data/movies.json, new series and new episodes to data/series.json, except those in data/blacklist.json (-- --pages 2 limits the list pages, -- --list <url> reads another list, such as the series list, instead, -- --details fills year/countries/rating/description of what is already there instead)
npm test         # all tests (node:test)

node --test test/site.test.js                                  # one test file
node --test --test-name-pattern="pager" "test/*.test.js"       # tests matching a name

npx --yes acorn --ecma5 --silent src/nav.js                    # check a browser script is still ES5
```

`build` and `serve` accept `--config <path/to/config.json>`. The folder holding that config file becomes the project root: `data/movies.json`, `data/series.json`, `data/blacklist.json` and `dist/` are always resolved beside it. Use this to build and serve a throwaway movie list instead of the real one. A movie or series that does not fit the format stops the build with a message naming it and the field.

There is no lint step. Needs Node 21+ (the test script relies on glob support in `node --test`).

## Architecture

```
data/movies.json + data/series.json  --build-->  dist/ (static site)  --serve-->  TV  --plays-->  each movie's own host
```

`scripts/build-site.js` and `scripts/serve.js` are thin entry points; their logic is in `lib/` as functions that take plain data, which is what the tests call.

**The movie list (`data/movies.json`) and the series list (`data/series.json`) are the only sources of the site, and both are hand-editable.** Each is a JSON array with its own reader in `lib/catalog.js`, `readCatalog` and `readSeriesCatalog`, which validate it and are the only readers the site uses. A movie:

```json
{ "title": "…", "url": "https://…", "ext": "m3u8", "genres": ["…"], "countries": ["…"], "year": 2024, "rating": 8.5, "description": "…", "thumbnail": "https://…", "subtitle": "https://…" }
```

- `title`, `url` and `ext` are required; `genres` defaults to none and `countries` is left out when there are none; `thumbnail` and `subtitle` are optional links; `year` (whole number), `rating` (0 to 10) and `description` are optional and only displayed.
- `readCatalog` returns exactly these fields (trimmed, `ext` lower-cased without a leading dot) and drops any other field.
- File order is display order: there is no date or sorting.

A series has `episodes` where a movie has `url` and `subtitle`; its other fields are a movie's:

```json
{ "title": "…", "ext": "m3u8", "genres": ["…"], "year": 2026, "rating": 9.5, "description": "…", "thumbnail": "https://…", "episodes": [{ "name": "1", "url": "https://…", "subtitle": "https://…" }] }
```

- `episodes` needs at least one episode and each needs a `url`; `name` is the text on the episode's tile and defaults to the position (`"1"` for the first); `subtitle` is optional. `ext` picks the player of every episode.
- A missing `data/series.json` is an empty list. Whether an entry is a series is told by `episodes`, in the crawler and in `lib/site.js` alike.

**The player is chosen by `ext`, never by the shape of the link** (`lib/players.js`): `mp4`, `m4v`, `webm`, `mkv` and `mov` use the browser's `<video>`; `m3u8` uses the HLS player. A link without a file extension is normal, so do not infer the player from the URL. Supporting a new kind of source means adding its `ext` to `PLAYER_BY_EXT`; an `ext` that is not listed fails validation.

**Site layout (`lib/site.js`)** — every list is pre-rendered, so filtering by genre and paging are plain links, not JavaScript:

- `index.html`, `p2.html`, … — the movies in file order; the home page lists no series
- `g/<genre-slug>/index.html`, `g/<genre-slug>/p2.html`, … — one paged list per genre of the movies
- `c/<country-slug>/index.html`, `c/<country-slug>/p2.html`, … — one paged list per country of the movies
- `s/index.html`, `s/p2.html`, …, `s/g/<genre-slug>/…` and `s/c/<country-slug>/…` — the same three kinds of list for the series, rendered only when there is a series
- `m/<movie-id>.html` — player page: an info column on the left (back link, title, then year, countries, rating, genres and description when the movie has them; the description is cut at 400 characters) and on the right a `<video>` carrying `data-player` (from `ext`) and, when the movie has one, `data-subtitle`; an HLS movie also loads hls.js

**Sections and filters.** Movies and series are two sections (`MOVIE_SECTION`, `SERIES_SECTION`), each a list of everything in it plus its own filter lists, one per genre and one per country (`GENRE_FILTER`, `COUNTRY_FILTER`, grouped by `groupMoviesByFilter`), so a filter page never mixes the two sections. A filter list is one dimension: there is no genre-and-country page, because every combination would have to be pre-rendered. Only the main countries have a list of their own, named in `COUNTRY_FILTER.mainNames` and shown in that order: "Âu Mỹ" (which also takes the English-speaking countries: Mỹ, Anh, Canada, Úc, Ireland, New Zealand), "Việt Nam", "Hàn Quốc" and "Trung Quốc" (which also takes Hồng Kông and Đài Loan). Every other country shares one list, "Quốc gia khác" (`restName`), shown last, so the menu stays one short row; genres are never merged. Every list page has three menu rows: the sections, with the one being viewed marked even inside a filter, then that section's genres, then its countries.

**Series player pages.** A series has one player page per episode: `m/<id>.html` plays the first, which is what a card opens, and `m/<id>/<position>.html` the others (`playerPagePath`). Under the title each shows the episode grid, `<div class="eps" id="eps">`: one small link per episode, the playing one marked `on`. A series longer than `EPISODES_PER_RANGE` (100) shows only the range holding the playing episode, under a row of links to the first episode of each range, so page weight does not grow with the square of the episode count. The `<video>` carries `data-next`, the page of the next episode, except on the last. One page per episode, not one page switching sources in JavaScript, is what keeps a series playable without JavaScript.

A card shows `★ rating · year` under the title when the movie has them, and a series its number of episodes. **The way back to the list rides in the link**: a movie has one player page but appears in many lists, so each card links to `m/<movie-id>.html#<its list page>`. `player.js` reads that hash and points the back link at `<list page>#<movie-id>` (the back link carries the site root and the id as `data-root` and `data-movie`, since an episode page is one folder deeper and its file name is not the id), opened with `location.replace` so the remote's Back key does not return to the movie; `nav.js` then focuses the card of that movie. No element has that id, so the browser does not jump to it on its own. Without JavaScript the back link stays the first page of the movie's section. `player.js` also opens an episode — a tile, or the next one when the video ends — with `location.replace` and the same hash, so the list page survives the whole series and Back leaves the series instead of walking back through its episodes.

**Keys on the player page.** Player pages load `nav.js` before `player.js`. While the video has the focus `player.js` takes every key in the capture phase and stops it; Up moves the focus to the playing episode's tile (the back link on a movie). While a link has the focus `nav.js` moves the arrows between the links of the info column, and a Right or Down it finds no link for goes to `player.js`'s second listener, which returns the focus to the video.

**Password lock (`password` in `config.json`, `src/lock.js`).** With a password, `renderSite` adds `lock.html`, and every other page gets a one-line inline script in its `<head>` that sends a browser without the `film-unlocked` flag in `sessionStorage` to `lock.html#<address of that page>`. `lock.js` compares what is typed with `data-password` on the form, sets the flag and returns with `location.replace` — only to a path on the same site, because anyone can write the part after `#`. Without a password none of this is rendered. This is a check in the browser, not access control: the password is in `lock.html`, and with JavaScript off the pages open as they are, which is what keeps the rule that pages work without JavaScript. The redirect is inline, not an asset, because it must run before the page draws and needs that page's own path to the site root.

Links are relative and built through `pathToSiteRoot`, so a page works from any depth. Movie ids are not stored in the list: they are derived at render time from the title, slugified and de-duplicated. Genres and countries are grouped by slug, so two spellings that slugify the same become one list. A name with no Latin letters or digits has an empty slug; `slugOrHashed` then gives it a prefix plus a hash (of the movie `url`, or of the genre or country name), because one shared fallback slug would merge every such movie or genre into a single page. `renderSite` returns `[{ path, html }]` and writes nothing; `scripts/build-site.js` wipes `dist/` and writes the result.

**Thumbnails.** The list shows 180×270 image tiles when at least one movie has a `thumbnail` (a movie without one gets a blank tile) and a text-only list when none has. Images are remote links used as they are — nothing is downloaded or resized at build time.

**Subtitles.** `player.js` fetches the `subtitle` link, converts `.srt` to WebVTT when the text does not start with `WEBVTT`, and attaches it as a `<track>` from a blob link. A static `<track>` is not used: it cannot read `.srt`, and a cross-origin one would force a CORS mode on the video that the movie host may not allow. The subtitle host must allow CORS; a failed load adds a notice to the info column and playback goes on.

**Server (`lib/server.js`)** serves only `dist/`. Every request path goes through `resolveInside` (`lib/safe-path.js`), which is the only guard against path traversal. Responses are `no-cache` with `Last-Modified`, so a rebuilt page reaches the TV without clearing its cache. It has no byte-range support, which is fine because it serves no video.

**Crawler (`scripts/crawl-motchill.js`, parsing in `lib/motchill.js`)** walks one motchill list page by page: its movie list by default, any other with `--list`. The series list (`/danh-sach/phim-bo/`, about 290 pages) is deliberately not a default — it holds more series than the repo should carry, so series are crawled on request. For each title the crawler reads the movie page (title, year, countries, genres in its HTML; rating and description in its schema.org JSON-LD block, typed `Movie` or `TVSeries`) and the watch page (the direct `.m3u8` link, and the episodes the first server lists), then appends `{ title, url, ext, genres, thumbnail, source, year, countries, rating, description }` to `data/movies.json`, or for a series the same without `url` plus `episodes: [{ name, url }]` to `data/series.json`. The watch page decides which of the two it is, not the list it was found in. The title is the name alone; a movie nobody has voted on gets no `rating`. `source` is the movie page it came from: a movie whose `source` is already in the catalog is not downloaded again, and one already there by `source` or `url` is never changed by a crawl. `--details` is the one exception and walks no list: for each catalog movie with a `source` that lacks `year`, `countries`, `rating` or `description` it reads the movie page again and fills only the missing fields (`fillMissingDetails`), turning a title earlier crawls wrote as `Name (year)` into `Name`. The catalog readers drop `source`, so the crawler reads and writes the JSON files itself. **Series:** a watch page listing several episodes is a series, except that a movie listing "Full" and "Thuyết Minh" is one movie. Each episode costs one download, of its own watch page; one that fails or has no stream is left out. The titles of a list page and the episodes of a series are crawled in parallel, with every download going through `inDownloadSlot`, which lets `CONCURRENT_DOWNLOADS` (6) run at a time; a failed download is retried with a growing pause while it keeps its slot. A series already in the catalog is the one thing a crawl changes: it gains the episodes it lacks (`findNewEpisodes`, `addNewEpisodes`, matched by name), after the ones it has, which stay as they are. Its page is read again only when the number in its list label ("Tập 6", "Hoàn Tất (24/24)") is higher than the count of episodes held (`hasEveryReleasedEpisode`), which is also what retries an episode left out earlier. **Streams:** the stream is the first `m3u8` server button with a link, skipping `SERVERS_FOR_MOTCHILL_PAGES_ONLY` — the server with `data-source="vs"` sends its video files with CORS for motchill's origin only (and wrapped as `.png`), so hls.js cannot play them from this site; a new episode often exists only there for a while. **Blacklist (`data/blacklist.json`, read by `lib/blacklist.js`)** is a hand-edited JSON array of texts naming movies the crawler must never add: a text starting with `http(s)://` is compared with the movie's `source` and `url`, any other text is a title (any letter case; without a year it matches every movie of that name, with a trailing `(year)` only that year's — the crawler passes the title as `Name (year)` for this check). The crawler checks it at three points — the page link before any download, the title before the watch page, the stream link after it (a movie only: a series is matched by page link and title) — and never removes a movie already in the catalog; the build does not read it. Both catalog files are saved after each list page. The parsing is regex over the site's HTML and breaks when its theme changes; a list page with no movies stops the crawl.

## Constraints that are easy to break

- **Browser scripts in `src/` must stay ES5** (`var`, no arrow functions, no template literals): old webOS browsers run an old Chromium. Run the acorn check above after editing them.
- **CSS must work in that old Chromium too**: no grid, custom properties, flex `gap`, `position: sticky`, `aspect-ratio` or `:focus-visible`. The list uses flex wrap with margins.
- **Pages must work without JavaScript.** Listing, filtering, paging and playback rely on HTML alone; `nav.js` and `player.js` add remote-control keys, the hls.js fallback, subtitles and the jump to the next episode.
- **Keep it light and self-contained**: no external requests, no web fonts, no libraries. Page weight is the main requirement of the project.
- **hls.js is the one exception, and only HLS player pages load it.** `src/hls.light.min.js` is the light build of hls.js 1.7.5 (Apache-2.0), copied unchanged from the npm package's `dist/`; it is 380 KB, so `lib/site.js` adds its `<script>` only when the movie's `ext` is `m3u8`. `player.js` leaves the plain `<video src>` to a browser that plays HLS itself and hands over to hls.js when that fails — `canPlayType` is not enough, because desktop Chrome answers "maybe" and then fails to load the playlist. An upgraded copy must still pass the acorn ES5 check.
- **A new site asset must be added in two places**: `SITE_ASSETS` in `scripts/build-site.js` and in `test/site.test.js`, whose link check fails on any `href`/`src` that does not resolve to a generated page or a listed asset.
- **Text from the movie list goes through `escapeHtml`** before it enters a page, including URLs placed in attributes.

## Conventions

- UI text is Vietnamese; code comments and log messages are English.
- Tests create real temp folders; wrap them in `fs.realpathSync` on macOS before comparing paths.
- Path-traversal tests use raw `http.request`, because `fetch` normalizes `..` before sending.
