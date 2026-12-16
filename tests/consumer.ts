import {
  CustomerStatus,
  Trenova,
  TrenovaError,
} from "@trenova/sdk";
import assert from "node:assert/strict";

assert.equal(CustomerStatus.Active, "Active");
const api = new Trenova({ baseUrl: process.argv[2], apiKey: "fixture" });
let count = 0;
for await (const page of api.customers.listPages({ limit: 1, count: false })) {
  assert.equal(page.offset, count++);
}
assert.equal(count, 2);
assert.equal(
  (await api.search.searchRecords({ resource: ["shipment", "customer"] }))
    .order,
  "recent",
);
await assert.rejects(
  api.customers.get("a/b"),
  (e: unknown) => e instanceof TrenovaError && e.status === 404,
);
await assert.rejects(
  api.shipments.create({ customerId: null, reference: "demo" }),
  (e: unknown) => e instanceof TrenovaError && e.status === 422,
);
