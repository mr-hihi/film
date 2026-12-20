# Rạp Nhà

A static, very light movie site for a TV browser (LG webOS). The only movie source is one JSON file of links; there is no database and the repo holds no video files.

## Daily use

1. Add movies to `data/movies.json`.
2. Run `npm run build` to render the HTML into `dist/`.
3. Run `npm run serve`, then open the `http://<machine-ip>:8080/` address it prints in the TV browser.

The machine running `npm run serve` and the TV must be on the same LAN. Needs Node 21 or later. While `npm run serve` is running, a rebuild only needs a page reload on the TV.

## Online copy (GitHub Pages)

Every push to `main` builds the site and publishes `dist/` to GitHub Pages (`.github/workflows/pages.yml`):

<https://mr-hihi.github.io/film/>

To update the online copy, edit `data/movies.json`, commit and push. No local build is needed for it.

## Format of `data/movies.json`

```json
[
  {
    "title": "Tên phim",
    "url": "https://example.com/phim/index.m3u8",
    "ext": "m3u8",
    "genres": ["Hành động", "Hài"],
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
| `thumbnail` | No | Link to the poster image |
| `subtitle` | No | Link to a `.vtt` or `.srt` subtitle file |

- Movies show in file order: to put a new movie first, add it at the top of the file.
- On a format error `npm run build` stops and names the movie and the field that is missing or wrong.

## Player by `ext`

| `ext` | Player |
|---|---|
| `mp4`, `m4v`, `webm`, `mkv`, `mov` | The browser's `<video>` tag |
| `m3u8` | HLS: played directly when the browser can, otherwise through hls.js (`src/hls.light.min.js`, version 1.7.5) |

The player is chosen by `ext`, not by the end of the link, so a link without `.m3u8` still plays when it says `"ext": "m3u8"`. When hls.js plays it, the host of the link must allow CORS. The safest format for a TV is `mp4` (H.264 + AAC).

## Posters and subtitles

- When at least one movie has a `thumbnail`, the list shows image tiles; a movie without one gets a blank tile with its title. When no movie has one, the list is text only, the lightest for a weak TV.
- Posters show in a 180×270 frame. Prefer small images (about 200–400px wide): large images are what slows a weak TV most.
- The player page loads the `subtitle` file and attaches it to the video. The subtitle host must allow CORS; when the load fails, the top bar shows "Không tải được phụ đề" and the movie keeps playing.

## Configuration (`config.json`)

| Key | Meaning |
|---|---|
| `siteTitle` | Title shown at the top of the page |
| `pageSize` | Movies per page |
| `port` | Port of `npm run serve` |

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Renders `dist/` from `data/movies.json` (`npm run update` is the same command) |
| `npm run serve` | Runs the server the TV opens |
| `npm run crawl` | Reads single movies from motchill's cinema list and adds the new ones to `data/movies.json` |
| `npm test` | Runs the tests |

## Getting movies from motchill

`npm run crawl` walks each page of `https://motchillgi.net/danh-sach/phim-chieu-rap/`, reads the title, year, genres, poster and `.m3u8` link of each movie and appends it to `data/movies.json`. Run `npm run build` afterwards.

- A movie already in the list (same `source` or `url`) is kept as it is, so hand edits survive and a re-run only adds new movies.
- Series are skipped.
- `npm run crawl -- --pages 2` reads only the first 2 pages; `npm run crawl -- --list <url>` reads another list of the same site.

## Remote control

- List page: arrow keys move between movies, genres and page numbers; OK opens.
- Player page: OK pauses or plays, left/right seeks 10 seconds, up goes to the back-to-list button.
