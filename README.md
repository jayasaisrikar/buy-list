# Buy List

A single household shopping list. Elders open it, type what they need, tick things off when bought.

- Eggshell-white, large type, 58px tap targets, works on a cheap phone.
- Server-rendered page: it still works if JavaScript is off. With JS on, the page refreshes itself every 8 seconds.
- Zero dependencies. One Node file, one JSON file, one persistent volume.
- `GET /healthz` for the platform's health check.

## API (for agents)

Write routes need `Authorization: Bearer $API_KEY`. Reads are open so the page works without a login.

| Method | Route | Body | Does |
|---|---|---|---|
| GET | `/api/items` | — | `{items: [...]}`; `?bought=0` open only, `?bought=1` bought only |
| POST | `/api/items` | `{name, note?, qty?, addedBy?}` or `{items: [...]}` | adds one or many |
| PATCH | `/api/items/{id}` | `{bought: true}` / `{bought: false}` / `{name?, note?, qty?}` | marks bought, un-buys, edits |
| DELETE | `/api/items/{id}` | — | removes |

Item shape: `{id, name, note, qty, addedBy, createdAt, boughtAt, boughtBy}`.

```bash
# what is on the list
curl -s https://<host>/api/items | jq

# add something (agent)
curl -s -X POST https://<host>/api/items \
  -H "Authorization: Bearer $API_KEY" -H 'content-type: application/json' \
  -d '{"name":"Atta 10 kg","note":"the chakki one","addedBy":"muse"}'

# tick it off
curl -s -X PATCH https://<host>/api/items/<id> \
  -H "Authorization: Bearer $API_KEY" -H 'content-type: application/json' \
  -d '{"bought":true,"by":"muse"}'
```

## Environment

| Var | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | listen port |
| `DATA_DIR` | `/data` | where `items.json` lives (mount a volume here) |
| `API_KEY` | — | bearer token for writes; empty = all writes refused |

## Run locally

```bash
API_KEY=test DATA_DIR=/tmp/buylist PORT=8099 node server.mjs
```
