# Retlex AI — Voice Commerce Demo Experience

Retlex AI helps Indian kirana shopkeepers bill customers while serving them. A seller can speak quantities and product names in Hindi, English, or Hinglish, check the result, and generate a bill that updates stock.

**Scaler × Wispr Flow · India Runs on Voice · Small Business**

## Start the judge demo

Install Docker with Compose v2, open the submitted branch in a terminal, and run:

```sh
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The first build downloads dependencies. Retlex opens its usual Billing workspace as Sharma Kirana Store. The Demo mode badge identifies the local sample shop. Startup needs no sign-in, API keys, or `.env` file.

1. In Google Chrome, open **Speech and Scan**. Select Hindi / Hinglish or English (India) in **Voice settings**, then hold the microphone while speaking. Allow microphone access when Chrome prompts. Browser speech recognition may require internet access.
2. Release the microphone and review the product matches. You can also type a billing command and select **Review order**, or add products from the existing catalogue cards. To try offline Hindi recognition, prepare and select the Vosk model in **Voice settings**.
3. Add the reviewed items to the bill, check the quantities and total, and save the bill. Open the receipt from the Bills tab or History.
4. Edit stock in **Your products**, check sales in **Analytics**, then reload to verify persistence. Open **Demo mode** and select **Reset demo data** to restore the sample inventory and sales.

| Language | Command | Expected lines |
| --- | --- | --- |
| Hindi | दो किलो चावल और आधा किलो चीनी | HMT Rice Kolam 1kg × 2 kg, Sugar × 0.5 kg |
| Hinglish | ek kilo atta aur do Parle G | Aata × 1 kg, Parle-G × 2 pc |
| English | one Amul milk and three matchbox | Amul Milk × 1 pc, Matchbox × 3 pc |

## Architecture

- **Next.js 16, React 19, TypeScript and Tailwind CSS** serve the billing UI.
- **Browser Web Speech** delivers a transcript. Typed commands enter at the same point. The existing Retlex parser and catalogue matcher resolve products, and the shared order calculation validates unit conversions and totals.
- **Demo storage** serves the original screens through Retlex’s merchant data adapter. The cart, stock edits, and sales ledger stay in browser storage. Each validated receipt deducts stock and supplies the dashboard calculations. The 32 products are a static selection from a Retlex kirana catalogue. The first eight are featured examples selected for the demo. Prices, pack sizes and Hindi names come from the catalogue. Demo stock and receipts are independent samples. Direct requests to merchant and cloud APIs are blocked.
- **Hosted Retlex** uses Google sign-in, Firebase Admin and Firestore for customer and shop data. Gnani AI is the configured fallback for eligible production speech requests. The existing production voice pipeline remains the baseline.

## Environment configuration

Docker enables demo mode explicitly. A local install also defaults to demo mode when a real Firebase Admin project is missing. For a hosted merchant build, use `RETLEX_MODE=production` and the provisioned Firebase configuration. Set the same mode at build and runtime. Vercel production defaults to merchant mode.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_*` | Optional Firebase web settings for a separately configured merchant installation |
| `RETLEX_MODE` | Optional `demo` or `production` selection |
| `FIREBASE_ADMIN_PROJECT_ID` | Project used by the hosted merchant backend |
| `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON` | Hosted service-account credential, stored server-side |
| `GNANI_API_KEY` | Hosted cloud speech correction |
| `GEMINI_API_KEY`, `REMOVE_BG_API_KEY` | Optional hosted product and image workflows |

The demo offers typed commands and catalogue selection when browser speech is unavailable. Google sign-in, cloud sync, Gnani correction, external image services, and public ordering are available through the respective hosted workflows and configuration. The demo uses only the sample shop.

## What was built for Round 2

Retlex AI existed before the hackathon. The pre-event Git baseline is `3df532d`. The local merchant authentication, Firebase Admin, billing and UI work already present when Round 2 preparation began is also prior work for this submission. Retlex’s existing billing, voice recognition, product matcher, inventory, and customer ordering are reused.

The Round 2 contribution includes **434 verified nonblank, non-comment lines of new runtime code**, conservatively counted in the demo commerce, local store, mode, shop, and status files. The count excludes catalogue data, tests, and pre-existing Retlex code.

The new work is the isolated browser datastore and merchant API adapter, including seed data, bill validation, inventory deductions, local cart and history persistence, reset, guided commands, automated coverage, and Docker startup. The application interface, reports and voice matching are the existing Retlex implementation. Wispr Flow development usage should be reported from the participant’s actual activity.

## Demo verification

Run the self-contained demo, inventory, billing, and hold-to-speak tests with:

```sh
node --import tsx --test src/lib/demo/commerce.test.ts src/lib/demo/local-store.test.ts src/lib/billing-hold-to-speak.test.ts
```

Some legacy matcher tests require a shop catalogue export that is excluded from this public snapshot.

## Links

- [Existing live Retlex AI](https://retlex.shop)
- [Retlex AI demo video](https://www.instagram.com/reel/Df-Ixyws3yT/)
