# Tools

Preparing videos is no longer done here: it moved to shelfvideo
(https://github.com/roumail/shelfvideo), which this app also takes its reader
from. Its README covers preparing with Docker or on a Mac, and its
`docs/shelf-setup.md` the Google Drive setup.

What stays here:

- `tools/release.sh`: cut a release (owner only), which deploys it.
- `tools/real-episode-check.mjs`: add and play a real prepared video in a
  browser, against the live site or a local copy (see `AGENTS.md`, Releases).
- `tools/vendor-shelfvideo.sh vX.Y.Z`: copy shelfvideo's reader at a release
  tag into `app/vendor/`; with `--check`, CI confirms the copy is byte for byte
  that tag's.
- `tools/check-hygiene.sh` and `tools/hooks/`: the commit hygiene check.
- `tools/diff-coverage.mjs`: CI's check that changed `app/` lines are covered.
