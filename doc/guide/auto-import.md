# Automatic import

`POST /api/torrents/import` takes a `.torrent` from another tracker, checks that you do not have the release yet, and creates its listing. Call it from your torrent client when a download completes.

- The listing **waits for review**: only you and staff see it until a moderator approves it on **Moderation → Pending**. See [Publish without review](#publish-without-review) for the exceptions.
- The title is looked up on TMDB: poster, synopsis, genres, director, cast, rating and trailer. The page links to TMDB, IMDb and TheTVDB. This needs a [TMDB key](./posters), set in **Administration → Integrations → Metadata** or as `TMDB_API_KEY` on the server. Without it, the listing only holds what the release name tells.
- Resolution, codecs, languages, release group and file list come from the `.torrent`.
- A pack of several seasons gets them in its name, read from its files: `Show.iNTEGRALE.MULTi` becomes `Show.iNTEGRALE.S01-S11.MULTi`. The name is kept when it already has a season, or when a season is missing in between.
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
| `draft=1` | Always wait for review, even when you may publish directly |

## Publish without review

An import is published at once when both are true:

- you are an administrator or moderator, or your role has **Can bypass moderation** (**Administration → Roles**), as for manual uploads;
- nothing is in doubt: `needsReview` is `false`.

`isApproved` in the response tells the outcome. Without a TMDB key, films and series always wait for review.

## Response

| Code | `status` | Meaning |
| --- | --- | --- |
| 201 | `created` | Listing created, published or pending |
| 200 | `duplicate` | Already on the tracker. Nothing was written |
| 200 | `new` | Dry run: the release would be created |
| 401, 403 | | Invalid API key, no upload permission, or **Allow legacy import tools** turned off in **REST API** |
| 422 | | Invalid or unsupported torrent |
| 409, 429, 502, 503 | | Try again later |

```json
{
  "success": true,
  "status": "created",
  "data": {
    "infoHash": "…",
    "name": "The.Matrix.1999.1080p.BluRay.x264-GROUP",
    "tmdb": "matched",
    "tmdbId": 603,
    "imdbId": "tt0133093",
    "isApproved": false,
    "needsReview": false,
    "posterFailed": false
  }
}
```

`tmdb` tells how the lookup went:

| `tmdb` | Meaning |
| --- | --- |
| `matched` | Same title, and same year when the release name has one |
| `uncertain` | Linked to the most likely title: check it |
| `not-found` | No plausible title. Fill the listing by hand |
| `disabled` | No TMDB key is set |
| `failed` | TMDB did not answer, or refused the key: see the server log |
| `not-video` | Music, books, games, software: no lookup |

`needsReview` is `true` when a video is not `matched`, or when no category fits.

To rebuild a pending listing, for example after setting the key, reject it and import the torrent again.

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
