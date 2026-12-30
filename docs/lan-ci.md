# LAN candidate and release procedure

## Before a run

1. Complete source review and get approval for the CI run. Integrate this change with the
   LAN patch, its native runtime lock and its tests. Record the full **integrated** commit SHA.
   Keep the branch at that SHA through the last upload. Do not use the CI change alone.
2. Check that the fork has Actions enabled. For manual dispatch, the workflow must also be
   registered on the default branch. Select `personal/preferred-lan-addresses-<version>` as
   the run ref and enter its full SHA. A tag or a different branch fails the source check.
   A push to that branch starts both candidate workflows. Each has its own queue.
3. **Check environment access before signing or uploading.** The owner must explicitly
   authorize the exact release branch under the existing protection rules for
   `macos-signing`. A future tag workflow would need separate tag authorization.
   Keep required reviews. Stop on a deployment rejection. Never remove the environment,
   move secrets to the repository or use another ref to bypass a rule.
   The signing step uses variable `APPLE_TEAM_ID` and secrets `APPLE_ID`,
   `APPLE_APP_SPECIFIC_PASSWORD`, `CSC_LINK` and `CSC_KEY_PASSWORD`.
4. Before enabling release dispatch, have the owner provision and protect
   `lan-release-review` with branch restrictions and required independent review.
   Check that self-approval is blocked. A workflow environment name alone does not
   establish an approval rule. If these controls are unavailable, stop at candidates.
   Restrict writes to the source branch and release tags. Do not run another publisher
   or edit the release during an upload.

The operator reported that after the fork was enabled again, a bot push started a run
and Ubuntu 24.04 passed. The annotation for `personal/ci-probe-20261230` showed
a deployment policy rejection for `macos-signing`. This does not establish runner
availability or signing permission for a release branch.

## Review and attach one platform

1. Use the successful run for that platform and SHA. Download its Actions artifact
   within 14 days. Record the run ID, attempt, SHA, file names, sizes and SHA-256 values.
   Check the source file and all entries in `SHA256SUMS-<platform>.txt`. Compare the
   checksum file's own SHA-256 with the value in the run log.
2. Test the exact signed macOS candidate on the approved Mac with an isolated profile.
   Record signature, notarization, launch, IPC, LAN settings and connection results.
   Require the hardware receipt, independent review and explicit publication authority.
   Linux needs its own complete cloud run, including the native sandbox launch, IPC,
   second instance and upgrade checks. Preserve any required NUC acceptance and review.
   A failed or pending Mac run does not block Linux. Keep each receipt with its SHA.
3. After approval, dispatch `lan-release.yml` on the same branch with the platform,
   full source SHA, candidate run ID, reviewed checksum file SHA-256 and destination.
   The environment reviewer must compare those inputs with the receipts and approval.
   The job downloads the existing candidate. It does not rebuild or sign it.
4. Use `draft` to create or extend the single draft for `lan-v<version>`. Only the
   attachment job has write access. Its shared queue serializes both platforms.
   The workflow cannot promote a draft. Before manual publication, verify the exact
   target SHA, all asset hashes, release notes and platform approvals. Publish only
   the authorized platforms. Check the resolved tag and download and hash the assets
   again. Keep the receipt for that readback.
5. For later Linux delivery, obtain separate approval and use `supplement-public`.
   This adds files to an existing public release immediately. The tag and release
   target must both identify the same full SHA. This requires a mutable release.
   The update manifest goes last. Repeat the remote readback after upload.

## Monitoring proposal and recovery

Track each platform by workflow path, branch, SHA, run ID and attempt. Track candidate,
hardware acceptance, review, upload and remote verification separately. Check annotations
before classifying a failure. An absent run, a pending approval and an unavailable runner
are separate states. Keep Linux in the cloud. Consider the existing local Mac fallback
only for a confirmed Mac infrastructure failure with separate authorization, no active
duplicate and the same reviewed source. Never use it to bypass policy, failed verification
or missing approval. A local candidate needs the existing separate review procedure.
Do not change the current monitor, routines, local scripts or receipts.

Stop on any source, tag, digest or approval mismatch. A partial upload is visible on a
public release. Retry only with the identical approved artifact after checking remote
state. Matching files are skipped. Missing digests, incomplete uploads and conflicts
require review. Do not replace files, move tags or delete a release. For a bad public
package, stop distribution through the approved incident procedure and prepare a new
version. To roll back CI, stop dispatches and revert this commit on a review branch.
A revert does not undo uploaded files or publication.

Run the offline release tests with `python3 -B scripts/test_lan_release.py` on Python 3.11
or later. The tests use a simulated GitHub API.
