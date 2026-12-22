# Automatic import

`POST /api/torrents/import` takes a `.torrent` from another tracker, checks that you do not have the release yet, and creates its listing. Call it from your torrent client when a download completes.

- The listing always **waits for review**, even when you are an administrator. Only you and staff see it until a moderator approves it on **Moderation → Pending**.
- The name, category, description, TMDB match and poster are filled in from the release name, as in [Cross-seed & recovery](./cross-seed#review-a-mixed-collection). Set `TMDB_API_KEY` on the server for the synopsis and poster.
- The announce URL, passkey and comments of the other tracker are never stored.

Your account needs the upload permission. Only import what you are allowed to share: many private trackers forbid it for some releases.

## Request

```bash
curl -H "Authorization: Bearer tk_..." \
  -F "torrent=@/path/release.torrent" \
  "https://tracker.example/api/torrents/import?lang=fr"
```

The key is the API key of the **Integrations** page. Limits: 30 imports per minute, 5 MB per `.torrent`, BitTorrent v1 only (v2 and hybrid torrents are refused).

| Parameter | Description |
| --- | --- |
| `lang` | Language of the description and TMDB search: `en` (default), `fr`, `es`, `de`, `it`, `zh`, `ja`, `ru`, `ar` |
| `dryRun=1` | Check for a duplicate and preview the listing. Nothing is written |

## Response

| Code | `status` | Meaning |
| --- | --- | --- |
| 201 | `created` | Draft created |
| 200 | `duplicate` | Already on the tracker. Nothing was written |
| 200 | `new` | Dry run: the release would be created |
| 401, 403 | | Invalid API key, or no upload permission |
| 422 | | Invalid or unsupported torrent |
| 409, 429, 502, 503 | | Try again later |

```json
{
  "success": true,
  "status": "created",
  "data": {
    "infoHash": "…",
    "name": "The.Matrix.1999.1080p.BluRay.x264-GROUP",
    "tmdbId": 603,
    "isApproved": false,
    "needsReview": false,
    "posterFailed": false
  }
}
```

`needsReview` is `true` when no category fits, when TMDB failed, or when it has no single certain match. Complete these listings by hand before approving them.

## Duplicates

A release is a duplicate when one of these already exists, pending listings included. `match` tells which:

| `match` | Same |
| --- | --- |
| `hash` | Info hash |
| `content` | Files and pieces, even if the info hash differs from one tracker to another |
| `name` | Name and exact size, for the same release cut into different pieces |

`data` is `null` when the existing listing is hidden from you. Another encode of the same film is a different release, not a duplicate. A rejected listing is deleted, so it can be imported again.

On a tracker older than the content index, [index the existing torrents](./cross-seed#upgrading-an-existing-tracker) once.

## qBittorrent

qBittorrent keeps the `.torrent` files in its `BT_backup` folder, named by info hash. Save this script, make it executable, and adjust the folder:

```bash
#!/bin/sh
# trackarr-import.sh <info hash>
curl -sS --retry 5 --retry-delay 60 \
  -H "Authorization: Bearer tk_..." \
  -F "torrent=@$HOME/.local/share/qBittorrent/BT_backup/$1.torrent" \
  "https://tracker.example/api/torrents/import?lang=fr" >> "$HOME/trackarr-import.log"
```

In **Options → Downloads → Run external program on torrent finished**, enter:

```
/path/trackarr-import.sh "%I"
```

The script holds your API key: `chmod 700` it.

## Seed the import

The import gets its own info hash on your tracker, so your client is not seeding it yet. Download the `.torrent` from its page and add it with the same save folder, or let the [CLI](./cross-seed#add-matches-to-qbittorrent-5) add approved releases to qBittorrent.
