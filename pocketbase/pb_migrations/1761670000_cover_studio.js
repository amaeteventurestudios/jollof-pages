/// <reference path="../pb_data/types.d.ts" />
// Covers designed in Jollof Studio: { paperback: { design, url, sentAt }, hardcover: { … } }.
// Lets the Cover tab reopen the same Studio design and say when the cover was last sent back.
// The previews are small JPEGs of each full wrap, so the Cover tab can show the cover PDF.
migrate(
  (app) => {
    const books = app.findCollectionByNameOrId("books");
    books.fields.add(new Field({ name: "cover_studio", type: "json", maxSize: 4000 }));
    for (const name of ["cover_full_preview", "cover_hardcover_preview"]) {
      books.fields.add(new Field({ name, type: "file", maxSelect: 1, maxSize: 5242880, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }));
    }
    app.save(books);
  },
  (app) => {
    const books = app.findCollectionByNameOrId("books");
    for (const name of ["cover_studio", "cover_full_preview", "cover_hardcover_preview"]) books.fields.removeByName(name);
    app.save(books);
  },
);
