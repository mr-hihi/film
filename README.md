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
    "language": "Vietsub",
    "genres": ["Hành động", "Hài"],
    "countries": ["Hàn Quốc"],
    "year": 2024,
    "rating": 8.5,
    "description": "Giới thiệu ngắn về phim.",
    "thumbnail": "https://example.com/phim/anh.jpg",
    "subtitle": "https://example.com/phim/phu-de.srt",
    "otherVersions": [
      { "language": "Thuyết Minh", "url": "https://example.com/phim/thuyet-minh/index.m3u8" }
    ]
  }
]
```

| Field | Required | Meaning |
|---|---|---|
| `title` | Yes | Movie title |
| `url` | Yes | Link to the movie source |
| `ext` | Yes | Kind of source; it picks the player (see the table below) |
| `language` | No | Language of `url`: `Vietsub`, `Thuyết Minh`, `Lồng Tiếng` or `Engsub`; it decides which language page lists the movie |
| `otherVersions` | No | The same movie in other languages, each `{ "language", "url" }` plus an optional `subtitle`; a language appears once, and the movie needs a `language` of its own |
| `genres` | No | Array of genres; each genre becomes a filter page |
| `countries` | No | Array of countries the movie comes from; the main ones each have a filter page — "Âu Mỹ" (with Mỹ, Anh, Canada, Úc, Ireland and New Zealand), "Việt Nam", "Hàn Quốc", "Trung Quốc" (with Hồng Kông and Đài Loan) — and all others share the page "Quốc gia khác" |
| `year` | No | Production year, a whole number |
| `rating` | No | Viewers' score, a number from 0 to 10 |
| `description` | No | Short introduction of the movie |
| `thumbnail` | No | Link to the poster image |
| `subtitle` | No | Link to a `.vtt` or `.srt` subtitle file |

- Each list has a page "Vietsub" and a page "Thuyết Minh", which takes `Lồng Tiếng` too. A movie in both languages is on both pages, and each opens the version it is named after; every other list opens `url`. The player page links to the other versions. A movie without a `language`, or in `Engsub` only, is on neither page.
- Movies show in file order: to put a new movie first, add it at the top of the file.
- On a format error `npm run build` stops and names the movie and the field that is missing or wrong.

## Format of `data/series.json`

A series is written like a movie, with `episodes` in place of `url` and `subtitle`:

```json
[
  {
    "title": "Tên phim bộ",
    "ext": "m3u8",
    "language": "Vietsub",
    "genres": ["Cổ trang"],
    "countries": ["Trung Quốc"],
    "year": 2026,
    "rating": 9.5,
    "description": "Giới thiệu ngắn về phim.",
    "thumbnail": "https://example.com/bo/anh.jpg",
    "episodes": [
      { "name": "1", "url": "https://example.com/bo/1/index.m3u8" },
      { "name": "2", "url": "https://example.com/bo/2/index.m3u8", "subtitle": "https://example.com/bo/2.vtt" }
    ],
    "otherVersions": [
      { "language": "Thuyết Minh", "episodes": [{ "name": "1", "url": "https://example.com/bo/thuyet-minh/1/index.m3u8" }] }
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
| `otherVersions` | No | The series in other languages, each `{ "language", "episodes" }`; one may have fewer episodes than the others |
| `language`, `genres`, `countries`, `year`, `rating`, `description`, `thumbnail` | No | As for a movie |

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
| `pageSize` | Movies per page, and the most results the search page shows |
| `port` | Port of `npm run serve` |
| `password` | Password asked before the site opens; leave it out, or empty, for a site without one |

### Search

"Tìm kiếm" in the first menu row opens the search page. Type part of a title, with or without the Vietnamese marks ("nguoi nhen" finds "Người Nhện"); the results appear as you type and cover movies and series together. A title is found when it contains every word typed, in any order. The page shows the first `pageSize` results in list order and says how many there are, so type more to narrow them down.

A result opens the movie's normal player page, and the back button there leads to the page of the movie list (or series list) that holds the movie, as if it had been opened from that list. The remote's Back key returns to the search results.

This is the only page that needs JavaScript: the site is static files, so the browser does the searching, over a copy of the titles the build puts in the page.

### Password

With a `password`, every page sends a browser that has not entered it yet to `lock.html`. The right password opens the page that was being opened — as soon as it is typed in full, without pressing OK — and stays entered until the browser tab is closed.

This keeps a passer-by out; it does not protect the list. The check runs in the browser, because the site is static files: the password can be read in the source of `lock.html`, a browser with JavaScript off opens every page, and `config.json` and `data/` are readable by anyone who can read the repository.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Renders `dist/` from `data/movies.json` and `data/series.json` (`npm run update` is the same command) |
| `npm run serve` | Runs the server the TV opens |
| `npm run crawl` | Reads motchill's cinema list and adds the new movies to `data/movies.json` |
| `npm run crawl -- --list <url>` | Reads another list of motchill, such as its series list; a series it finds goes to `data/series.json`, and one already there gains its new episodes and languages |
| `npm run crawl -- --new` | Reads a list only down to the titles an earlier crawl already added, then stops |
| `npm run crawl -- --from-page 57 --pages 10` | Reads 10 list pages starting at page 57; `--pages` alone starts at the first page |
| `npm run crawl -- --details` | Fills the `year`, `countries`, `rating`, `description` and `language` that movies and series already in the two files lack |
| `npm test` | Runs the tests |

## Getting movies from motchill

`npm run crawl` walks each page of `https://motchillcc.net/danh-sach/phim-chieu-rap/`, or of the list given with `--list`. It reads the title, year, countries, genres, rating, description, poster and `.m3u8` link of each title in each language it comes in, and appends a single movie to `data/movies.json` and a series, with the link of every episode, to `data/series.json`, whichever list it was found in. Run `npm run build` afterwards.

Series are crawled only on request, because there are too many to keep them all: `npm run crawl -- --list https://motchillcc.net/danh-sach/phim-bo/ --pages 2` reads the first 2 pages of the series list, and any other list page of the site (a genre, a country) works the same way. That list is long (about 290 pages) and every episode costs one page download; the crawler downloads 6 pages at a time. Both files are saved after each list page, so a stopped crawl keeps what it found, and running it again skips what is already there and goes on from where it stopped.

A crawl does not download a title that the two files already hold in every language, and with every episode, that the list names, but by default it still walks every page of the list, and reads again each title it could not add. Two options cut that walk short, and both combine with `--list`:

- `--new` stops where the previous crawl began. A list shows its latest titles first and carries no dates, so the crawl takes 12 titles in a row that are already in the files as the sign that everything after them was crawled before; titles it cannot add (no stream yet, a blacklisted one, a movie or series of a country, genre or year not crawled) do not count either way. A title that had no stream then and has not come back to the top of the list since is not tried again: a crawl without `--new` does that.
- `--from-page <number>` starts at that page of the list, and `--pages <count>` reads that many pages, so a long list can be crawled a part at a time: `--from-page 57 --pages 10` reads pages 57 to 66.

The rules on what a crawl may add are in `lib/crawl-rules.js` and hold for every site a crawler reads, not for motchill alone. To keep the file small, a crawl adds a series only when one of its countries is English-speaking ("Âu Mỹ", Mỹ, Anh, Canada, Úc, Ireland, New Zealand), Hàn Quốc, Chinese-speaking (Trung Quốc, Hồng Kông, Đài Loan) or Nhật Bản, it is not from before 2000, it is not a horror one, and no Southeast Asian country other than Việt Nam and Singapore made it too (unless an English-speaking one did); the list is `SERIES_COUNTRIES_TO_CRAWL` and the year `OLDEST_YEAR_TO_CRAWL`, which holds for movies too. Horror, for series and movies alike, means that Kinh Dị is one of the genres (`GENRES_NOT_TO_CRAWL`) and none of Khoa Học, Phiêu Lưu, Viễn Tưởng and Hành Động is (`GENRES_TO_CRAWL_ANYWAY`), because motchill tags many action and science-fiction titles as horror too. A series of any other country, one whose page names no country, one from 1999 or earlier, or a horror one is not added, and the crawl's last line counts them; a series whose page names no year is added. A movie is not added when it is a horror one, when it is from before 2000, or when it comes from Nga, Ấn Độ or Southeast Asia (`MOVIE_COUNTRIES_NOT_TO_CRAWL`; Việt Nam and Singapore are not among them) and no English-speaking country made it too; it is counted in the same place, and any other movie is added, one whose page names no year included. A series already in the file keeps gaining its new episodes whatever its country, genres and year.

- What a title already in the files holds is kept as it is, so hand edits survive. A title is known by the path of its `source`, so it stays the same one when motchill moves to another domain (motchillgi.net now sends its visitors to motchillcc.net).
- A title already in the files gains the languages that have come out since, in `otherVersions`, and a series also the episodes, added after the ones it has. Its page is read again only when the list names a language the file lacks, or a later episode than one of the languages holds.
- Only streams that play from another site are taken. Motchill's second server ("VIP #2") serves its video files to motchill's own pages only, so an episode that exists only there is left out until the first server has it; a later crawl then adds it. A series or movie with no such stream yet is skipped the same way.
- Every language a page lists is read, each from its own server: the first one listed (usually Vietsub) goes to the title's own fields, the others to `otherVersions`. Two servers in one language ("Thuyết Minh VIEON", "Thuyết Minh TV360") make one version.
- A movie named in `data/blacklist.json` is never added. The file is a JSON array of texts, each a title or a link:

  ```json
  ["Phim Ấy", "Phim Kia (2024)", "https://motchillcc.net/phim/phim-no/"]
  ```

  A title matches in any letter case; a title without a year blocks every movie of that name, and one ending in `(year)` blocks only the movie of that year. A link is the movie's page on motchill (its `source` in `data/movies.json`) or its stream `url`. The blacklist only stops new movies: one already in `data/movies.json` stays until you delete it there. A series is blocked by its title or its page link, not by the link of an episode.
- `npm run crawl -- --pages 2` reads only the first 2 pages of the list; `npm run crawl -- --list <url>` reads that list of the same site instead of the cinema list.
- `npm run crawl -- --details` adds no movie: for each movie or series that has a `source` and lacks a `year`, `countries`, `rating`, `description` or `language`, it reads the movie page again and fills only the fields that are missing. One that lacked its `language` gains its `otherVersions`, and a series its new episodes, in the same go. A title it finds as `Name (year)`, the way earlier crawls wrote it, becomes `Name` now that the year has its own field.

## Remote control

- List page: arrow keys move between movies, the menu (the two lists, then the languages, the genres and the countries of the list being viewed) and page numbers; OK opens. One filter applies at a time: a language, a genre or a country.
- Search page: it opens with the search box selected. Down goes from the box to the first result and Up from the first row of results back to the box; Up from the box reaches the menu.
- Player page: OK pauses or plays, left/right seeks 10 seconds. Up goes to the left column: the tile of the episode playing, or the back-to-list button of a movie. There the arrow keys move between the tiles, the button and the links to the other languages, OK opens, and right from the last tile of a row, or down from the last row, returns to the video.
