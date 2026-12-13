// Runs the checks, in headless Edge through playwright-core.
//
// Engine checks (checks/engine) run the compiled engine on a bare test page. Page checks
// (checks/page) run against the site: by default the last production build, which this
// script serves on port 3111 and stops at the end.
//
//   pnpm check                                 everything
//   pnpm check type sweep                      only the checks whose names start with these
//   pnpm check --url http://localhost:3000     page checks against a running server (dev is slower)
//   pnpm check --verbose                       every line each check prints
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const args = process.argv.slice(2);
const urlAt = args.indexOf("--url");
const given = urlAt >= 0 ? args[urlAt + 1] : null;
const verbose = args.includes("--verbose");
const names = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--url");
const pick = (dir) =>
  readdirSync(join(here, dir))
    .filter((f) => f.endsWith("-check.mjs") && (!names.length || names.some((n) => f.startsWith(n))))
    .map((f) => join(here, dir, f));
const engine = pick("engine");
const page = pick("page");

// The engine compiled for the test page, plus the Right now script, which one check runs
// without its GitHub panel.
function compile() {
  const out = join(here, "harness", "js");
  const ts = (dir) => readdirSync(join(repo, dir)).filter((f) => f.endsWith(".ts")).map((f) => `${dir}/${f}`);
  const tsc = join(repo, "node_modules", "typescript", "bin", "tsc");
  const options = ["--outDir", out, "--rootDir", "src/swarm", "--target", "es2022", "--module", "es2022"];
  options.push("--moduleResolution", "bundler", "--lib", "dom,dom.iterable,es2022", "--skipLibCheck");
  const r = spawnSync(process.execPath, [tsc, ...ts("src/swarm"), ...ts("src/swarm/actions"), ...options], { cwd: repo, stdio: "inherit" });
  if (r.status !== 0) process.exit(1);
  const typescript = createRequire(import.meta.url)("typescript");
  const source = readFileSync(join(repo, "src", "sections", "Now.swarm.ts"), "utf8");
  const { outputText } = typescript.transpileModule(source, { compilerOptions: { module: typescript.ModuleKind.ES2022, target: typescript.ScriptTarget.ES2022 } });
  mkdirSync(join(out, "sections"), { recursive: true });
  writeFileSync(join(out, "sections", "Now.swarm.js"), outputText.replace(/"@\/swarm\//g, '"../'));
}

const up = (url) => fetch(url).then((r) => r.ok, () => false);

// The newest change under these folders, to tell whether the build is older than the code.
const newest = (dir) =>
  readdirSync(dir, { withFileTypes: true }).reduce((t, e) => {
    const p = join(dir, e.name);
    return Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }, 0);

async function serve() {
  const id = join(repo, ".next", "BUILD_ID");
  if (!existsSync(id)) exit("No production build: run `pnpm build` first, or pass --url.");
  if (Math.max(newest(join(repo, "src")), newest(join(repo, "content"))) > statSync(id).mtimeMs) {
    console.log("Note: the code is newer than the last build, so the page checks test the old one. Run `pnpm build` first.\n");
  }
  const url = "http://localhost:3111";
  if (await up(url)) exit("Port 3111 is already in use: stop that server, or pass --url.");
  const next = join(repo, "node_modules", "next", "dist", "bin", "next");
  const server = spawn(process.execPath, [next, "start", "-p", "3111"], { cwd: repo, stdio: "ignore" });
  for (let i = 0; i < 60 && !(await up(url)); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await up(url))) exit("The production server did not start.", () => server.kill());
  return { url, stop: () => server.kill() };
}

function exit(message, cleanup) {
  console.error(message);
  cleanup?.();
  process.exit(1);
}

// Runs one check, then prints its tally and anything that went wrong.
function run(file, arg) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file, arg], { cwd: repo });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      const lines = out.split("\n");
      const passed = lines.filter((l) => l.startsWith("PASS")).length;
      const failed = lines.filter((l) => l.startsWith("FAIL")).length;
      const ok = code === 0;
      console.log(`${ok ? "ok  " : "FAIL"}  ${file.slice(here.length + 1).replace(/\\/g, "/")}: ${passed} passed${failed ? `, ${failed} failed` : ""}${!ok && !failed ? " (it stopped early)" : ""}`);
      const show = verbose ? lines.filter(Boolean) : lines.filter((l) => /^(FAIL|INFO)/.test(l) || (!ok && /Error|at .*check\.mjs/.test(l)));
      for (const l of show.slice(0, verbose ? Infinity : 12)) console.log(`        ${l.slice(0, 300)}`);
      resolve({ passed, ok });
    });
  });
}

const results = [];
if (engine.length) {
  compile();
  for (const f of engine) results.push(await run(f, repo));
}
if (page.length) {
  const server = given ? { url: given, stop: () => {} } : await serve();
  process.on("SIGINT", () => { server.stop(); process.exit(130); });
  try {
    for (const f of page) results.push(await run(f, server.url));
  } finally {
    server.stop();
  }
}
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length} files, ${results.reduce((n, r) => n + r.passed, 0)} checks passed${bad ? `, ${bad} files with failures` : ", all passed"}`);
process.exit(bad ? 1 : 0);
