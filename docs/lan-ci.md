# LAN candidate and release procedure

## Before a run

1. Complete source review and get approval for the CI run. Integrate this change with the
   LAN patch, its native runtime lock and its tests. Record the full **integrated** commit SHA.
   Keep the branch at that SHA through the last upload. Do not use the CI change alone.
2. Check that the fork has Actions enabled. For manual dispatch, the workflow must also be
   registered on the default branch. Select `personal/preferred-lan-addresses-<version>` as
   the run ref and enter its full SHA. A tag or a different branch fails the source check.
   A push starts only the Linux candidate workflow, `lan-appimage.yml`, on GitHub
   `ubuntu-24.04`. Linux and macOS can proceed independently.
3. Use the Mac mini for the native macOS build, signing, notarization, hardware
   acceptance and publication. Follow the existing local procedure at the same
   reviewed SHA. Keep the local receipt separate from the Linux Actions receipt.
   Do not submit local files to the cloud candidate uploader.
4. Before enabling release dispatch, have the owner provision and protect
   `lan-release-review` with branch restrictions and required independent review.
   Check that self-approval is blocked. A workflow environment name alone does not
   establish an approval rule. If these controls are unavailable, stop at candidates.
   Restrict writes to the source branch and release tags. Do not run another publisher
   or edit the release during an upload.

## Review both platforms and use one release

1. Download the successful Linux Actions artifact for the reviewed SHA within
   14 days. Record the run ID, attempt, SHA, file names, sizes and SHA-256 values.
   Check `source-linux.txt` and all entries in `SHA256SUMS-linux.txt`. Compare the
   checksum file's own SHA-256 with the value in the run log.
2. Test the exact signed macOS candidate on the approved Mac with an isolated profile.
   Record signature, notarization, launch, IPC, LAN settings and connection results.
   Require the hardware receipt, independent review and explicit publication authority.
   Linux needs its own complete cloud run, including the native sandbox launch, IPC,
   second instance and upgrade checks. Preserve any required NUC acceptance and review.
   Keep each receipt with its SHA.
3. After Linux approval, dispatch `lan-release.yml` on the same branch with the
   full source SHA, candidate run ID, reviewed checksum file SHA-256 and destination.
   The environment reviewer must compare those inputs with the receipts and approval.
   The job downloads the existing candidate. It does not rebuild or sign it.
4. Use `draft` to create or extend the single draft for `lan-v<version>`. Use the
   same tag and full SHA for local macOS publication. Coordinate both publishers
   manually. The Actions queue cannot lock the local publisher.
   The workflow cannot promote a draft. Before manual publication, verify the exact
   target SHA, all asset hashes, release notes and platform approvals. Publish only
   the authorized platforms. Check the resolved tag and download and hash the assets
   again. Keep the receipt for that readback.
5. For later Linux delivery, obtain separate approval and use `supplement-public`.
   This adds files to an existing public release immediately. The tag and release
   target must both identify the same full SHA. This requires a mutable release.
   The update manifest goes last. Repeat the remote readback after upload.

## Monitoring and recovery

Track Linux by workflow path, branch, SHA, run ID and attempt. Track macOS by
the local Mac mini receipt and SHA. Record acceptance, review, upload and remote
verification separately for each platform. Check Linux run annotations before
classifying a failure.

Stop on any source, tag, digest or approval mismatch. A partial upload is visible on a
public release. Retry only with the identical approved artifact after checking remote
state. Matching files are skipped. Missing digests, incomplete uploads and conflicts
require review. Do not replace files, move tags or delete a release. For a bad public
package, stop distribution through the approved incident procedure and prepare a new
version. To roll back CI, stop dispatches and revert this commit on a review branch.
A revert does not undo uploaded files or publication.

Run the offline release tests with `python3 -B scripts/test_lan_release.py` on Python 3.11
or later. The tests use a simulated GitHub API.
