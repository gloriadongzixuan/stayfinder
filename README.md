# StayFinder

**Find the stay you saw.**

A friend sends you a screenshot of a guesthouse. You remember the name and the city, but the link is gone. StayFinder uses those clues to look for the original Airbnb room page.

## How it works

1. Enter a name, city or description, add up to five images of the same stay, or do both.
2. Click **Find my stay**. Confirm before sharing images. Adding or editing clues never starts a search.
3. Check the suggested room on Airbnb, then use the heart there to save it. You can also copy the clean room URL.

Submitting a full Airbnb room link on its own? StayFinder strips tracking parameters in the browser without calling a search service.

## What the app can find

The hosted app chooses the search from the inputs. Text alone uses web search. Images use visual search with any recognizable listing or host clues extracted on the device. If a description is present, StayFinder searches each distinct image with those clues and runs a separate text query. It compares results by Airbnb room ID. Canceling image sharing cancels the search. The local CLI supports text search only.

The browser runs Tesseract locally. It loads English, French, Spanish, Simplified Chinese, Japanese and Korean plus up to two supported browser preferences. The build includes 18 OCR models covering 17 languages, counting both Chinese scripts together.

The server searches web results through Tavily, checks official Airbnb hosts and numeric room paths, and groups regional links by room ID. If a result only shows a cookie notice, an indirect match requires the title and city in multiple Airbnb collection results and the same room ID in two searches. That association can be wrong. Always compare the listing title, photos and host before booking.

StayFinder does not scrape Airbnb, log you in, book a stay or change your wishlist. Search coverage depends on the public index. It may return no match, including for a real listing.

## Run locally

Use Node.js 24.12 or newer and npm. From the repository root run

```sh
npm ci
npm test
npm run build
bash start.sh
```

Open [the local app](http://127.0.0.1:5186/) if your browser does not open automatically. Leave the terminal running. Press Control+C to stop.

To use online search, verify that you are on Tavily Researcher Free with pay-as-you-go and automatic upgrades off. Enter YES and paste a dedicated key at the hidden prompt. For link cleanup alone, press Return at the first prompt. Never commit credentials or add them to browser code.

For frontend development, leave the local server running and use `npm run dev` in a second terminal. The Vite proxy forwards search requests to port 5186.

## Privacy and limits

Images stay in the browser until confirmation. Text-only clues go to the server and Tavily, then optionally DeepSeek after an inconclusive search. Confirmed image searches send compressed JPEGs and typed or extracted clues to DeepSeek through the server. Only share images you have permission to use. Crop personal details out first. Each online submission can use up to two Basic search credits. The public configuration uses Cloudflare D1 for shared quota counters. Optional paid search uses a separate monthly counter. See DEPLOY.md before enabling it. Five submissions per IP address per UTC day are allowed. People on the same network can share that limit.

[Privacy and usage](public/privacy.html) · [Cloudflare deployment](DEPLOY.md) · [Third-party notices](NOTICES.txt)

## Contributing

Run `npm test` and `npm run build` before submitting a change. Tests use synthetic data and mocked requests. Include a minimal example with fictitious details when reporting a mismatch. Please keep screenshots, API keys and booking information out of issues and pull requests.

Built with React, TypeScript, Vite and Tesseract.js. The optional AI provider interface is inactive. No AI subscription is required.

MIT licensed. Independent project, unaffiliated with Airbnb.
