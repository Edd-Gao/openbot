import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

REPO = "Edd-Gao/openbot"
CANDIDATE = Path("candidate")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def source():
    env = os.environ
    version = json.loads(Path("package.json").read_text())["version"]
    sha = env["BUILD_SOURCE_SHA"]
    branch = "personal/preferred-lan-addresses-" + version
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version), "Invalid version")
    require(env["GITHUB_REPOSITORY"] == REPO and env["GITHUB_REF"] == "refs/heads/" + branch,
            "Wrong repository or branch")
    require(re.fullmatch("[0-9a-f]{40}", sha) and sha == env["GITHUB_SHA"], "Wrong build SHA")
    if env["GITHUB_EVENT_NAME"] != "push":
        require(env["GITHUB_EVENT_NAME"] == "workflow_dispatch" and env["EXPECTED_SHA"] == sha,
                "Dispatch SHA does not match")
    require(subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() == sha,
            "Wrong checkout")
    subprocess.run(["git", "diff", "--quiet", "HEAD", "--"], check=True)
    return version, sha, branch


def filenames(platform, version):
    require(platform == "linux", "Only Linux candidates are supported")
    return [f"OpenBot-{version}-x86_64.AppImage", "latest-linux.yml"]


def digest(path):
    require(not path.is_symlink() and path.is_file() and path.stat().st_size, "Invalid " + path.name)
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def candidate(platform, version, sha, record=False):
    names = filenames(platform, version)
    receipt = f"SHA256SUMS-{platform}.txt"
    stamp = f"source-{platform}.txt"
    if record:
        CANDIDATE.mkdir()
        for name in names:
            path = Path("dist", name)
            require(not path.is_symlink() and path.is_file(), "Missing " + name)
            path.rename(CANDIDATE / name)
        (CANDIDATE / stamp).write_text(sha + "\n")
    require((CANDIDATE / stamp).read_bytes() == (sha + "\n").encode(), "Wrong candidate source")
    hashes = {name: digest(CANDIDATE / name) for name in [stamp, *names]}
    data = "".join(f"{value}  {name}\n" for name, value in hashes.items()).encode()
    path = CANDIDATE / receipt
    if record:
        path.write_bytes(data)
    require(path.read_bytes() == data, "Candidate checksums differ")
    hashes[receipt] = digest(path)
    require({p.name for p in CANDIDATE.iterdir()} == set(hashes), "Unexpected files")
    if record:
        print(f"{receipt} SHA-256: {hashes[receipt]}")
    else:
        require(hashes[receipt] == os.environ["RECEIPT_SHA256"], "Receipt was not approved")
    return hashes


def api(path, *options):
    endpoint = path if path.startswith("https://") else f"repos/{REPO}/{path}"
    return json.loads(subprocess.check_output(["gh", "api", endpoint, *options]))


def pages(path):
    return [item for page in api(path + "?per_page=100", "--paginate", "--slurp") for item in page]


def select(platform, sha, branch):
    require(platform == "linux", "Only Linux candidates are supported")
    run_id = os.environ["CANDIDATE_RUN"]
    require(re.fullmatch("[1-9][0-9]*", run_id), "Invalid candidate run")
    run = api("actions/runs/" + run_id)
    require(run["head_repository"]["full_name"] == REPO and run["head_sha"] == sha
            and run["head_branch"] == branch and run["event"] in ("push", "workflow_dispatch")
            and run["path"] == ".github/workflows/lan-appimage.yml"
            and run["status"] == "completed" and run["conclusion"] == "success",
            "Wrong or unsuccessful platform run")
    return f"lan-{platform}-{sha}-{run['run_attempt']}"


def check_refs(branch, sha, tag, public):
    require(api("git/ref/heads/" + branch)["object"]["sha"] == sha, "Branch moved")
    refs = [r for r in api("git/matching-refs/tags/" + tag) if r["ref"] == "refs/tags/" + tag]
    if not refs:
        require(not public, "Missing public tag")
        return
    obj = refs[0]["object"]
    if obj["type"] == "tag":
        obj = api("git/tags/" + obj["sha"])["object"]
    require(obj["type"] == "commit" and obj["sha"] == sha, "Wrong tag target")


def release_id(tag, sha, public):
    matches = [r for r in pages("releases") if r["tag_name"] == tag]
    require(len(matches) <= 1, "Ambiguous release")
    if matches:
        return matches[0]["id"]
    require(not public, "No public release to supplement")
    return api("releases", "-f", "tag_name=" + tag, "-f", "target_commitish=" + sha,
               "-f", "name=" + tag, "-F", "draft=true")["id"]


def verify_asset(asset, expected):
    require(asset["state"] == "uploaded" and asset.get("digest") == "sha256:" + expected,
            "Unverified or different asset: " + asset["name"])


def attach(version, sha, branch, hashes, destination):
    require(set(hashes) == {"source-linux.txt", "SHA256SUMS-linux.txt", *filenames("linux", version)},
            "Expected the exact Linux candidate files")
    require(destination in ("draft", "supplement-public"), "Invalid destination")
    public = destination == "supplement-public"
    tag = "lan-v" + version
    check_refs(branch, sha, tag, public)
    release = "releases/" + str(release_id(tag, sha, public))

    def inspect():
        check_refs(branch, sha, tag, public)
        info = api(release)
        require(info["tag_name"] == tag and info["draft"] == (not public)
                and info["target_commitish"] == sha, "Wrong release state or source")
        assets = {}
        for item in pages(release + "/assets"):
            name = item["name"]
            if name in hashes:
                require(name not in assets, "Duplicate asset")
                verify_asset(item, hashes[name])
                assets[name] = item
        return assets

    present = inspect()
    for name in sorted(hashes, key=lambda n: n.startswith("latest-")):
        if name in present:
            continue
        item = api(f"https://uploads.github.com/repos/{REPO}/{release}/assets?name={name}",
                   "-X", "POST", "--input", str(CANDIDATE / name), "-H", "Content-Type: application/octet-stream")
        require(item["name"] == name, "Unexpected upload name")
        verify_asset(item, hashes[name])
        present = inspect()
    require(present.keys() == hashes.keys(), "Incomplete upload")


def main():
    version, sha, branch = source()
    mode = sys.argv[1]
    if mode == "source":
        with open(os.environ["GITHUB_ENV"], "a") as output:
            print("VERSION=" + version, file=output)
    elif mode == "record":
        candidate(sys.argv[2], version, sha, record=True)
    else:
        require(os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch", "Manual release only")
        platform = os.environ["PLATFORM"]
        name = select(platform, sha, branch)
        if mode == "select":
            with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                print("name=" + name, file=output)
        elif mode == "attach":
            attach(version, sha, branch, candidate(platform, version, sha), os.environ["DESTINATION"])
        else:
            raise ValueError("Unknown command")


if __name__ == "__main__":
    main()
