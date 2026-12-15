# Adding your Anthropic API key (optional)

Inventory Tracker is free to use and works **without** an API key. The key switches on the two features that need Claude and live web search:

- **F13 Market watch:** current prices from Carrefour and Talabat for your most-bought items, plus market news.
- **F12 Written recommendations:** Claude reads your quarterly plan and the market research, and writes concrete savings actions.

Without a key, the Plan tab still shows the full quarterly plan with calculated numbers and rule-based recommendations.

> **The key field is empty on purpose.** This project is published for anyone to use. Each person uses their own key and pays only for their own usage.

## 1. Get a key

1. Go to **[platform.claude.com](https://platform.claude.com/)** and sign in, or create an account.
2. Add a payment method under **Billing**. API usage is paid separately from a Claude.ai subscription.
3. Open **API keys** and click **Create key**. Copy the key, which starts with `sk-ant-`. It's shown only once.
4. Recommended: set a **monthly spend limit** in the Console, so costs can never surprise you.

## 2. Give the key to the app

Choose the way you run the app.

### GitHub Codespaces (recommended: the key never touches your files)
1. On GitHub, open **Settings → Codespaces → Codespaces secrets → New secret**.
2. Name: `ANTHROPIC_API_KEY`. Value: your key. Under **Repository access**, choose your `inventory-tracker` repository.
3. Restart your codespace (**Code → Codespaces → ⋯ → Stop codespace**, then open it again) and run `npm start`.

### On your own computer
1. In the project folder, copy `.env.example` to `.env`.
2. Fill in the key line:
   ```
   ANTHROPIC_API_KEY=sk-ant-…your key…
   ```
3. Restart the app.

`.env` is excluded from Git, so the key is never uploaded to GitHub.

### Docker
```bash
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=sk-ant-… -v $(pwd)/data:/app/data -v $(pwd)/uploads:/app/uploads inventory-tracker
```

## 3. Check it worked
When the app starts, it prints `AI features: on (model claude-sonnet-5-5)`. In the app, the **Plan** tab shows **AI is on** and the buttons **Check market prices** and **Write recommendations with Claude** are enabled.

If it says *"The Anthropic API key was not accepted"*, the key was copied incompletely or has been deleted. Create a new one (test T28).

## Options

| Setting | Default | What it does |
|---|---|---|
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | The Claude model used. A smaller model such as `claude-haiku-5-5` costs less |
| `MARKET_DOMAINS` | `carrefouruae.com,talabat.com` | The only sites searched for prices (comma-separated) |
| `MARKET_CITY` / `MARKET_COUNTRY` / `MARKET_TIMEZONE` | `Dubai` / `AE` / `Asia/Dubai` | Localises searches. `MARKET_COUNTRY` is a two-letter country code |

## Cost

You pay Anthropic for:
- **web searches:** $10 per 1,000 searches, i.e. 1 US cent per search; failed searches are not billed
- **tokens:** the text Claude reads and writes, at the model's normal price

The app limits every action:

| Action | Searches at most |
|---|---|
| Check market prices (prices + news) | 8 + 3 = 11 |
| Write recommendations | 3 |
| Repeat checks | at most once every 10 minutes; the last result is saved and shown for free |

See the current prices at [claude.com/pricing](https://claude.com/pricing) and in the [web search documentation](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool).

## Privacy: what is sent

| Sent to Anthropic | Never sent |
|---|---|
| Item names, quantities and unit prices of the items you check or plan | Receipt files |
| Quarterly totals, fees and spending **per category** | Payment descriptions and remarks, which may contain people's names |
| The market prices and news found | Your API key (it stays on the server and is never sent to the browser) |

Requests go directly from your app server to `api.anthropic.com`. The app stores the results in your own database (`market_checks`, `plans`).

## How it works (for developers)

`src/ai.js` calls the [Messages API](https://platform.claude.com/docs/en/api/overview) with the server-side web search tool (`web_search_20250305`, which every model supports). Long searches that stop with `pause_turn` are continued automatically. Answers are requested as JSON and checked:
- A price is kept only if its link is one of the pages the search actually returned.
- Numbers must be valid.

Without a key, `src/ai.js` reports "off", and every AI route answers with HTTP 503 and a clear message.
