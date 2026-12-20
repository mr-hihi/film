# Rạp Nhà

A static, very light movie site for a TV browser (LG webOS). The only sources are two JSON files of links, one of movies and one of series; there is no database and the repo holds no video files.

## Daily use

1. Add movies to `data/movies.json` and series to `data/series.json`.
2. Run `npm run build` to render the HTML into `dist/`.
3. Run `npm run serve`, then open the `http://<machine-ip>:8080/` address it prints in the TV browser.

The machine running `npm run serve` and the TV must be on the same LAN. Needs Node 21 or later. While `npm run serve` is running, a rebuild only needs a page reload on the TV.

To update the online copy, edit `data/movies.json` or `data/series.json`, commit and push. No local build is needed for it.

## Format of `data/movies.json`

```json
[
  {
    "title": "Tên phim",
    "url": "https://example.com/phim/index.m3u8",
    "ext": "m3u8",
    "genres": ["Hành động", "Hài"],
    "countries": ["Hàn Quốc"],
    "year": 2024,
    "rating": 8.5,
    "description": "Giới thiệu ngắn về phim.",
    "thumbnail": "https://example.com/phim/anh.jpg",
    "subtitle": "https://example.com/phim/phu-de.srt"
  }
]
```

| Field | Required | Meaning |
|---|---|---|
| `title` | Yes | Movie title |
| `url` | Yes | Link to the movie source |
| `ext` | Yes | Kind of source; it picks the player (see the table below) |
| `genres` | No | Array of genres; each genre becomes a filter page |
| `countries` | No | Array of countries the movie comes from; the main ones each have a filter page — "Âu Mỹ" (with Mỹ, Anh, Canada, Úc, Ireland and New Zealand), "Việt Nam", "Hàn Quốc", "Trung Quốc" (with Hồng Kông and Đài Loan) — and all others share the page "Quốc gia khác" |
| `year` | No | Production year, a whole number |
| `rating` | No | Viewers' score, a number from 0 to 10 |
| `description` | No | Short introduction of the movie |
| `thumbnail` | No | Link to the poster image |
| `subtitle` | No | Link to a `.vtt` or `.srt` subtitle file |

- Movies show in file order: to put a new movie first, add it at the top of the file.
- On a format error `npm run build` stops and names the movie and the field that is missing or wrong.

## Format of `data/series.json`

A series is written like a movie, with `episodes` in place of `url` and `subtitle`:

```json
[
  {
    "title": "Tên phim bộ",
    "ext": "m3u8",
    "genres": ["Cổ trang"],
    "countries": ["Trung Quốc"],
    "year": 2026,
    "rating": 9.5,
    "description": "Giới thiệu ngắn về phim.",
    "thumbnail": "https://example.com/bo/anh.jpg",
    "episodes": [
      { "name": "1", "url": "https://example.com/bo/1/index.m3u8" },
      { "name": "2", "url": "https://example.com/bo/2/index.m3u8", "subtitle": "https://example.com/bo/2.vtt" }
    ]
  }
]
```

| Field | Required | Meaning |
|---|---|---|
| `title`, `ext` | Yes | As for a movie; `ext` is the kind of source of every episode |
| `episodes` | Yes | Array of episodes, at least one, in the order they are watched |
| `episodes[].url` | Yes | Link to the source of the episode |
| `episodes[].name` | No | What the episode's tile shows, as text (`"1"`, `"12"`, `"Đặc biệt"`); without it the episode is numbered by its position |
| `episodes[].subtitle` | No | Link to a `.vtt` or `.srt` subtitle file of the episode |
| `genres`, `countries`, `year`, `rating`, `description`, `thumbnail` | No | As for a movie |

Series show in file order, and a format error stops `npm run build` the same way. The file may be missing: the site then has no series list.

## Player by `ext`

| `ext` | Player |
|---|---|
| `mp4`, `m4v`, `webm`, `mkv`, `mov` | The browser's `<video>` tag |
| `m3u8` | HLS: played directly when the browser can, otherwise through hls.js (`src/hls.light.min.js`, version 1.7.5) |

The player is chosen by `ext`, not by the end of the link, so a link without `.m3u8` still plays when it says `"ext": "m3u8"`. When hls.js plays it, the host of the link must allow CORS. The safest format for a TV is `mp4` (H.264 + AAC).

## Configuration (`config.json`)

| Key | Meaning |
|---|---|
| `siteTitle` | Title shown at the top of the page |
| `pageSize` | Movies per page |
| `port` | Port of `npm run serve` |
| `password` | Password asked before the site opens; leave it out, or empty, for a site without one |

### Password

With a `password`, every page sends a browser that has not entered it yet to `lock.html`. The right password opens the page that was being opened — as soon as it is typed in full, without pressing OK — and stays entered until the browser tab is closed.

This keeps a passer-by out; it does not protect the list. The check runs in the browser, because the site is static files: the password can be read in the source of `lock.html`, a browser with JavaScript off opens every page, and `config.json` and `data/` are readable by anyone who can read the repository.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Renders `dist/` from `data/movies.json` and `data/series.json` (`npm run update` is the same command) |
| `npm run serve` | Runs the server the TV opens |
| `npm run crawl` | Reads motchill's cinema list and adds the new movies to `data/movies.json` |
| `npm run crawl -- --list <url>` | Reads another list of motchill, such as its series list; a series it finds goes to `data/series.json`, and one already there gains its new episodes |
| `npm run crawl -- --details` | Fills the `year`, `countries`, `rating` and `description` that movies and series already in the two files lack |
| `npm test` | Runs the tests |

## Getting movies from motchill

`npm run crawl` walks each page of `https://motchillgi.net/danh-sach/phim-chieu-rap/`, or of the list given with `--list`. It reads the title, year, countries, genres, rating, description, poster and `.m3u8` link of each title, and appends a single movie to `data/movies.json` and a series, with the link of every episode, to `data/series.json`, whichever list it was found in. Run `npm run build` afterwards.

Series are crawled only on request, because there are too many to keep them all: `npm run crawl -- --list https://motchillgi.net/danh-sach/phim-bo/ --pages 2` reads the first 2 pages of the series list, and any other list page of the site (a genre, a country) works the same way. That list is long (about 290 pages) and every episode costs one page download; the crawler downloads 6 pages at a time. Both files are saved after each list page, so a stopped crawl keeps what it found, and running it again skips what is already there and goes on from where it stopped.

- A movie already in the list (same `source` or `url`) is kept as it is, so hand edits survive and a re-run only adds new movies.
- A series already in `data/series.json` gains the episodes that have come out since, added after the ones it has; nothing else about it changes. Its page is read again only when the list shows a later episode than the file holds.
- Only streams that play from another site are taken. Motchill's second server ("VIP #2") serves its video files to motchill's own pages only, so an episode that exists only there is left out until the first server has it; a later crawl then adds it. A series or movie with no such stream yet is skipped the same way.
- Only the first dub of a series is read (usually the subtitled one).
- A movie named in `data/blacklist.json` is never added. The file is a JSON array of texts, each a title or a link:

  ```json
  ["Phim Ấy", "Phim Kia (2024)", "https://motchillgi.net/phim/phim-no/"]
  ```

  A title matches in any letter case; a title without a year blocks every movie of that name, and one ending in `(year)` blocks only the movie of that year. A link is the movie's page on motchill (its `source` in `data/movies.json`) or its stream `url`. The blacklist only stops new movies: one already in `data/movies.json` stays until you delete it there. A series is blocked by its title or its page link, not by the link of an episode.
- `npm run crawl -- --pages 2` reads only the first 2 pages of the list; `npm run crawl -- --list <url>` reads that list of the same site instead of the cinema list.
- `npm run crawl -- --details` adds no movie: for each movie or series that has a `source` and lacks a `year`, `countries`, `rating` or `description`, it reads the movie page again and fills only the fields that are missing. A title it finds as `Name (year)`, the way earlier crawls wrote it, becomes `Name` now that the year has its own field.

## Remote control

- List page: arrow keys move between movies, the menu (the two lists, then the genres and the countries of the list being viewed) and page numbers; OK opens. One filter applies at a time: a genre or a country.
- Player page: OK pauses or plays, left/right seeks 10 seconds. Up goes to the left column: the tile of the episode playing, or the back-to-list button of a movie. There the arrow keys move between the tiles and the button, OK opens, and right from the last tile of a row, or down from the last row, returns to the video.
