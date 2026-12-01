/// <reference path="../pb_data/types.d.ts" />
// Covers designed in Jollof Studio: { paperback: { design, url, sentAt }, hardcover: { … } }.
// Lets the Cover tab reopen the same Studio design and say when the cover was last sent back.
migrate(
  (app) => {
    const books = app.findCollectionByNameOrId("books");
    books.fields.add(new Field({ name: "cover_studio", type: "json", maxSize: 4000 }));
    app.save(books);
  },
  (app) => {
    const books = app.findCollectionByNameOrId("books");
    books.fields.removeByName("cover_studio");
    app.save(books);
  },
);
