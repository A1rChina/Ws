const fs = require("fs");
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
// Bundle the upstream styles and license in both self-contained outputs.
const toneFile = (name) => fs.readFileSync("vendor/tone/" + name, "utf8");
const css = [
  "01-tokens.generated",
  "02-base-typography",
  "02c-layout-utilities",
  "03-surfaces-glass",
  "04-controls-tactile",
  "05-motion-transitions",
  "button",
  "card",
  "badge",
  "input",
  "alert",
  "feedback",
  "interactive",
  "typography",
  "overlays",
  "07-a11y-print",
  "auto-floor",
]
  .map((name) => toneFile(name + ".css"))
  .join("\n");
const styles =
  "/*! Tone UI v12.0.0\n" +
  toneFile("LICENSE") +
  "*/\n" +
  require("esbuild").transformSync(
    css + "\n" + fs.readFileSync("style.css", "utf8"),
    { loader: "css", minify: true },
  ).code;
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync(
  demo ? "Ways-SCM.html" : "dist/index.html",
  fs
    .readFileSync("shell.html", "utf8")
    .replace("/*CSS*/", () => styles)
    .replace("/*JS*/", () => js),
);
