// Called only by the production Workers Builds job, before the Worker upload.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const wrangler = (args, json = false) =>
  execFileSync("wrangler", args, {
    encoding: "utf8",
    stdio: ["ignore", json ? "pipe" : "inherit", "inherit"],
  });
const config = JSON.parse(fs.readFileSync("wrangler.jsonc", "utf8"));
const db = config.d1_databases.find((entry) => entry.binding === "DB");
if (!db.database_id) {
  const databases = JSON.parse(wrangler(["d1", "list", "--json"], true));
  if (!databases.some((entry) => entry.name === db.database_name))
    wrangler(["d1", "create", db.database_name, "--update-config=false"]);
}
wrangler(["d1", "migrations", "apply", "DB", "--remote"]);
