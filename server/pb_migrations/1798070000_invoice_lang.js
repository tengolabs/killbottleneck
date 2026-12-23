/// <reference path="../pb_data/types.d.ts" />
// The language an invoice was issued in (whole-app analysis 5, c9-2): the PDF used to be composed in the language of
// the interface at the moment of download, so one invoice came out as "FAKTURA … 3 900,00 Kč" one day and as
// "INVOICE … 3,900.00 CZK" another. The language of the person who issued it is now stored with the invoice.
// Invoices issued before this field stay empty and follow the interface as they did.
migrate((app) => {
  const inv = app.findCollectionByNameOrId("invoices");
  if (!inv.fields.getByName("lang")) {
    inv.fields.add(new TextField({ name: "lang", max: 2 }));
    app.save(inv);
  }
}, (app) => {
  const inv = app.findCollectionByNameOrId("invoices");
  if (inv.fields.getByName("lang")) {
    inv.fields.removeByName("lang");
    app.save(inv);
  }
});
