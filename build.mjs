/** Build the browser app into dist/. */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, readFile, rm, writeFile } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await cp("public", "dist", { recursive: true });
const result = await build({
  entryPoints: ["src/client/app.tsx", "src/client/style.css"], outdir: "dist/assets", entryNames: "[name]-[hash]", chunkNames: "[name]-[hash]", splitting: true, bundle: true, minify: true,
  format: "esm", target: ["es2022", "safari16"], jsx: "automatic", jsxImportSource: "preact", external: ["/fonts/*"], metafile: true,
});
let page = await readFile("src/client/index.html", "utf8");
for (const [file, info] of Object.entries(result.metafile.outputs)) {
  // Parts that load later, such as the games, are not named in the page.
  if (/^src\/client\/(app\.tsx|style\.css)$/.test(info.entryPoint ?? "")) page = page.replace(file.endsWith(".js") ? "{{js}}" : "{{css}}", file.slice("dist".length));
  console.log(file, `${Math.round(info.bytes / 1024)} KB`);
}
await writeFile("dist/index.html", page);

// The service worker keeps these files on the device. Its version changes whenever one of them does.
const files = Object.keys(result.metafile.outputs).map(file => file.slice("dist".length));
const kept = ["/app.webmanifest", "/ear.js", "/icon.svg", "/icon-app-192.png", "/fonts/gabarito.woff2", "/fonts/hyperlegible.woff2"];
const worker = await readFile("src/client/sw.js", "utf8"), hash = createHash("sha256").update(page).update(worker);
for (const file of kept) hash.update(await readFile(`public${file}`));
await writeFile("dist/sw.js", worker.replace("{{version}}", hash.digest("hex").slice(0, 10)).replace("{{files}}", JSON.stringify(["/", ...files, ...kept])));
