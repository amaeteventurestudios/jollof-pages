# Categories and Keywords planner: plan

Status: plan only, no code yet. Written December 1, 2026, from Dave Chesson's article "How to Find
Amazon Book Categories Most Authors Miss" and his video "How to Choose Amazon Book Categories in
2023", which the owner shared.

## The goal in one line

Help an author pick three Amazon categories they can really hit #1 in, and the keywords that keep
Amazon from moving the book out, with the numbers in front of them instead of guesses.

## Decisions already made (owner, December 1, 2026)

- **Two products, one engine.** AuthorNX gets the full research tool: search any keyword, any
  category, any book, to decide what to write and where it can rank. Jollof Pages gets a light
  version tied to the book being written: Find on Amazon for keywords and for categories always
  works from that book's own title, subtitle, series, hook, description and manuscript. There is
  no free search box on Jollof Pages. Both call the same Amazon data module, so a fix or the later
  switch to paid data reaches both.

- **Data source: Amazon's public pages (option B).** The Associates product API needs qualifying
  sales to stay open, so it is not an option now. The owner accepts the risk that Amazon's terms
  forbid automated collection, because for now the owner is the only user.
- **Before Jollof Pages opens to the public, switch to a paid data service** (for example Keepa).
  So everything that reads Amazon goes through one module that can be swapped, and the planner is
  shown only to accounts with the new `amazon_planner` flag until then.
- **Never use an author's Amazon or KDP sign-in.** Only public pages, read slowly and saved.

## What is already live (PR #40, PR #41)

- Find on Amazon (real reader searches): keywords from Amazon's search suggestions.
- Find on Amazon (real categories): walks Amazon's public Best Sellers tree for **Books** only
  (`src/lib/amazon-categories.ts`), keeps paths that exist, deepest first, pages saved for a day,
  notices robot checks. Ghost categories never appear, because a ghost has no Best Sellers page.

## What the planner adds, in build order

### Step 1. Kindle store too
Walk the Kindle eBooks Best Sellers tree as well as Books; most first-time #1s happen in Kindle.
Each suggestion says which store it is in, written the way KDP shows it ("Kindle Books > Self-Help
> Self-Esteem").

### Step 2. Sales needed to be #1 and to reach the top 10
For each candidate category: read its Best Sellers page, open the #1 and #10 books, read their
Amazon Best Sellers Rank (ABSR) from the product page, and turn each rank into sales a day.
- Our own rank-to-sales curve, separate for Kindle and print, kept in one file with its sources,
  always shown as "about N sales a day (estimate)".
- Saved for 2 hours (Amazon updates ranks about that often).
- Shown as two numbers per category and sorted easiest first.

### Step 3. Go narrow, automatically
Starting from the categories that fit the book (from the title, subtitle, description and the
Amazon keywords), go down every level that exists and rank the deepest real categories by
"sales to #1". Never offer a top-level shelf on its own.

### Step 4. Category keywords
For each chosen category, read the titles and subtitles of its top 20 books, find the phrases that
repeat, and keep only the ones that are also real Amazon searches. Offer 1 or 2 of them for the
keyword boxes, with the reason: "keeps your book in Self-Esteem".

### Step 5. One planner screen
A "Plan categories and keywords" panel in Book details, Discovery: three categories with "sales to
#1 / top 10", a fit note for each, the 7 keyword boxes filled (5 reader searches + 2 category
keywords), and "use this plan" or change any line. Warnings, in plain words:
- "Too broad: try one level down."
- "Two picks under the same parent: you are only really in one."
- "This category needs about 300 sales a day to be #1."

### Step 6. After launch: are we still there?
Once the book has an Amazon link (we already store ASINs), read its product page once a day:
which categories Amazon really shows it in, its rank in each, and whether a category got harder.
Tell the author when Amazon moved the book or a better category opened up.

## Left out for now, on purpose

- **Duplicate categories.** Spotting them needs KDP's own category list, only visible when signed
  in to KDP. We will not use anyone's sign-in. Revisit with the paid data service.
- **Search volume per keyword.** Amazon does not publish it; a paid service may.

## How it stays safe and honest

- One module (`src/lib/server/amazon-data.ts`) does all Amazon reading, so moving to a paid service
  later changes one file.
- Every page saved (tree: a day; ranks: 2 hours); at most one request a second; stop and say
  "Amazon asked us to slow down" on a robot check, never retry in a loop.
- Every estimate is labelled an estimate. If a number could not be read, the screen says so
  instead of guessing.
- A daily health check reads one known category and one known book; if Amazon's page layout
  changed, it tells the owner before an author notices.

## Tests

- Saved copies of real Amazon pages (Best Sellers, product page, robot check) as test fixtures, so
  readers are tested without visiting Amazon.
- Rank-to-sales curve: known points give the expected sales.
- Planner rules: broad-only paths dropped, two picks under one parent warned, results sorted.
