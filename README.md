# @trenova/sdk

Build the ESM package with `npm ci` and `npm run build` in this directory. Use Node 20.3+ or Bun in a trusted server process.

```ts
import { Trenova, TrenovaError } from "@trenova/sdk";

const client = new Trenova({
  baseUrl: "https://dispatch.example.com",
  apiKey: process.env.TRENOVA_API_KEY!,
});

try {
  for await (const page of client.customers.listPages({ limit: 25 })) {
    for (const customer of page.results) console.log(customer.name);
  }
  const shipment = await client.shipments.create(
    { reference: "PO-12345" },
    { idempotencyKey: "import-12345" },
  );
  console.log(shipment.id);
} catch (error) {
  if (error instanceof TrenovaError) console.error(error.status, error.problem);
  else throw error;
}
```

Set `timeoutMs` and `retries` on the client or pass an AbortSignal in a method's final options argument. Use `undefined` to omit a field and `null` to clear a nullable value.

## Authentication

Create an API key under **Admin → API keys** in Trenova. Store the token in a secret manager.
Use the gateway origin without a path. The client sends a bearer token over HTTPS.
Keep the key on a trusted server and grant only the permissions your integration needs.

## Development

Run `npm ci && npm test` with Python 3.12 and Node 24.
The tests use a local HTTP fixture with a dummy credential. Generated operations and models
come from Trenova's OpenAPI contracts. Update those contracts before regenerating the client.

Use Conventional Commits. Once enabled, Release Please proposes the next version and changelog in a pull
request. Merging that PR creates a GitHub release with a downloadable package.

### Maintainer setup

Configure the repository secret `SDK_RELEASE_TOKEN` with write access to contents,
pull requests and issues for this repository. Alternatively, if GitHub Actions is
allowed to create pull requests, set the repository variable `SDK_USE_GITHUB_TOKEN`
to `true`. Run **SDK release** on main after configuration. Verification runs even
when release credentials are absent.
