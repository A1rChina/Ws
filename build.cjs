const fs = require("fs");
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
