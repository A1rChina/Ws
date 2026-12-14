const fs = require("fs");
if (
  process.argv.includes("--deploy") &&
  process.env.WORKERS_CI_BRANCH === "main"
)
  require("./prepare-d1.cjs");
// Deploy-only runners can use the versioned production page without npm install.
if (
  process.argv.includes("--deploy") &&
  !fs.existsSync("node_modules/esbuild") &&
  fs.statSync("dist/index.html", { throwIfNoEntry: false })?.size
) {
  console.log("Using prebuilt dist/index.html");
  process.exit(0);
}
const demo = process.argv.includes("--offline");
const js = require("esbuild").buildSync({
  entryPoints: ["app.js"],
  bundle: true,
  define: { OFFLINE_DEMO: String(demo) },
  minify: true,
  write: false,
}).outputFiles[0].text;
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync(
  demo ? "Ways-SCM.html" : "dist/index.html",
  fs
    .readFileSync("shell.html", "utf8")
    .replace("/*CSS*/", () => fs.readFileSync("style.css", "utf8"))
    .replace("/*JS*/", () => js),
);
