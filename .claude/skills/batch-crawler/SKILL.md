---
name: batch-crawler
description: Build or extend a batch crawler that walks a site's list pages into a catalog file — site survey, entry identity, re-runs that download nothing twice, filters before downloads, walk controls (new-only, page window), download slots, verification on a throwaway catalog. Load before writing or changing a crawler for a new site or a new list.
---

# Batch crawler

A batch crawler walks a site's **list pages**, follows each listed title to its **detail page** and its **asset page** (the page that holds the stream, file or price being collected), and appends entries to a **catalog file**. Every rule below serves one property: a **re-run** costs almost nothing and changes nothing it already wrote.

Worked example: this repo's motchill crawler — `scripts/crawl-motchill.js` (the walk and all I/O) and `lib/motchill.js` (parsing and merge rules), with their story in `CLAUDE.md` § Crawler. Read it before designing a second crawler; reuse its shape, and its shared pieces (`lib/blacklist.js`, `lib/countries.js`, the catalog readers) instead of writing new ones.

## Steps

1. **Survey the site.** Save one list page, the last list page, one detail page and one asset page to the scratchpad and read them. Done when every catalog field has a named page and pattern, and these are answered from the saved pages, each with the evidence:
   - how the list pages are addressed and where the last page number is;
   - the list's order (latest updated first?) — check by marking which titles of pages 1, 2, 3 and a deep page a previous crawl already holds;
   - whether a list item carries a date, and which cheap signal on it says the title changed (an episode count in a label, a price, a version);
   - which variants of the asset exist (servers, qualities) and how the page tells them apart.
2. **Prove the asset works where it will be used.** Request it the way the consumer will (from the target site's origin, in the target browser or player) for each variant. Done when one crawled link is seen working there, and each variant that works only on the source site is named in an exclusion list with the reason.
3. **Settle scope with the user.** Measure a sample crawl (entries, bytes per entry, downloads per entry) and multiply by the list's page count. Done when the user has chosen the default list, what a crawl leaves out (by country, year, kind), and the size the repo may carry. A list too large to keep is an option the user passes, never the default.
4. **Build**, parsers first: pure functions taking page text and returning plain data, each with a fixture test cut from the saved pages; then the thin script that downloads, calls them and saves. Done when the rules under "What the crawler keeps" each have the code that enforces them.
5. **Verify on a throwaway catalog**, pointed at by a config option, never on the real file. Done when all four are observed: a crawl of two pages adds entries; the same crawl again adds nothing and reports every title as known; a new-only crawl on a copy of the real catalog stops near the top; one added entry works in the consumer.
6. **Write down** each command and option, and each rule a user can trip over (what is left out, what a re-run retries), in the repo's docs.

## What the crawler keeps

**Identity and re-runs**
- Each entry stores `source`, the detail page it came from. A listed title whose `source` is in the catalog costs zero downloads.
- A crawl appends; an entry already there stays as written, so hand edits survive. The exceptions are named and narrow: a growing entry gains the parts it lacks (matched by name, added after the ones it has), and a fill-details mode writes only the fields an entry lacks.
- The cheap signal from the list item decides whether a known entry is read again (label says 6 episodes, catalog holds 5).
- The asset page decides what kind of entry a title is, whatever list it was found in.

**Decide early, download late**
- Order the checks by cost: the link from the list item before any download, the title after the detail page, the asset link after the asset page. A leave-out rule (blacklist, country, year) runs at the earliest point that holds its input, and always before the per-part downloads, which are most of the cost.
- A title left out by a rule is counted in the summary line, one number per rule, with no line of its own.
- State how each rule treats a missing value (no country: left out; no year: kept) in code and docs.

**Walking less of a list**
- Page window: a start page plus a page count, so a long list is crawled a part at a time.
- New-only: list pages rarely carry dates, so "since the last crawl" is read from the list's order — latest first — and the catalog itself. The walk ends after N titles in a row (12 in the example) that the catalog already holds. A title the crawler cannot add counts neither way: it looks the same whether it is new or skipped by every crawl before. A failed title breaks the row.
- "Stop at the first page that adds nothing" is the wrong rule: the top of a list is often titles whose asset is not out yet, so the crawl would stop above the new ones.
- New-only never retries an old title that had no asset; the full walk does. Say so in the docs.

**Downloads**
- Every download goes through one limiter (6 slots in the example), so parallel titles and parallel parts together stay under one ceiling. Measure what the site tolerates before choosing it.
- A failed download retries with a growing pause while it keeps its slot, which slows the whole crawl exactly when the site struggles. Each request has a timeout.
- The user agent is a generic client name carrying nothing about the user or the project.

**Saving and failing**
- Save after each list page; a stopped crawl keeps what it found and the re-run carries on.
- A part that fails or has no asset is left out of its entry, and the next crawl finds it missing and tries again. Nothing half-read is written.
- A list page with no items stops the crawl with an error naming the page: the layout changed.
- One line per list page, then one summary line counting every outcome: added, grown, known, each leave-out rule, skipped, failed.

## Gotchas no page confesses

- Node keeps a whole page in memory for as long as any substring cut from it lives; a long crawl keeps thousands. Copy each extracted text out of the page (`Buffer.from(text).toString()`), or the heap fills after some hundreds of pages.
- The first variant button can exist with an empty link; take the first variant that has a link and is not excluded.
- Structured data on a detail page changes type with the kind of title (`Movie`, `TVSeries`); accept every type the catalog covers.
- One title can be listed under two detail pages; compare the asset link as well as `source` before adding, and count the second as known.
