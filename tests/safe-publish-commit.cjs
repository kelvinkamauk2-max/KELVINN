const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "ironteal-safe-publish-"));
const run = (cwd, args) => execFileSync("git", args, { cwd, stdio: "pipe", encoding: "utf8" });
try {
  const bare = path.join(root, "remote.git");
  const seed = path.join(root, "seed");
  const local = path.join(root, "local");
  run(root, ["init", "--bare", bare]);
  run(root, ["init", seed]);
  run(seed, ["config", "user.name", "test"]);
  run(seed, ["config", "user.email", "test@example.invalid"]);
  fs.writeFileSync(path.join(seed, "base.txt"), "base\n");
  run(seed, ["add", "base.txt"]); run(seed, ["commit", "-m", "base"]);
  run(seed, ["branch", "-M", "main"]); run(seed, ["remote", "add", "origin", bare]); run(seed, ["push", "-u", "origin", "main"]);\n  run(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  run(root, ["clone", bare, local]);
  run(local, ["config", "user.name", "test"]); run(local, ["config", "user.email", "test@example.invalid"]);
  fs.writeFileSync(path.join(local, "published.txt"), "published output\n");
  run(local, ["add", "published.txt"]);
  fs.writeFileSync(path.join(local, "residual.txt"), "generated but intentionally unstaged\n");
  const helper = path.resolve("scripts/safe-publish-commit.sh");
  execFileSync("bash", [helper, "Test safe publishing commit"], { cwd: local, stdio: "pipe" });
  assert.strictEqual(fs.readFileSync(path.join(local, "residual.txt"), "utf8"), "generated but intentionally unstaged\n", "residual generated output must be restored");
  assert.strictEqual(run(local, ["status", "--porcelain"]).trim(), "?? residual.txt", "residual file must remain uncommitted");
  const verify = path.join(root, "verify");
  run(root, ["clone", bare, verify]);
  assert.strictEqual(fs.readFileSync(path.join(verify, "published.txt"), "utf8"), "published output\n", "only staged publishing output must reach main");
  assert(!fs.existsSync(path.join(verify, "residual.txt")), "unstaged generator output must not be pushed");
  console.log("Safe publishing isolates residual output, rebases and restores it without force-pushing.");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
