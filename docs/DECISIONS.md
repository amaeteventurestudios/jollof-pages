# Decisions

Short records of product and design decisions for Jollof Pages, newest last.

| Date | Decision | What was built, and why |
| --- | --- | --- |
| 2026-12-04 | Covers are designed in Jollof Studio only | The Cover tab had two cover tools stacked together: the old Desk designer (layouts, colours, typeface, title size, pictures, AI artwork panel) and the "Design in Jollof Studio" button. Writers found it confusing. The tab now shows the Studio button, a read-only list of what goes on the cover (title, subtitle, author, back cover text, trim, pages, spine) with links to change each in Book details or Format, the cover Studio last sent back, and a small link to upload a cover made elsewhere. Studio already does everything the old designer did, and better; its AI artwork uses the same credits and links to top-ups. The old designer code is left in the repo, unused, so earlier colour and font choices still seed Studio. |
