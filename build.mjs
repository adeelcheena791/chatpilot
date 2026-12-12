/** Build the browser app into dist/. */
import { build } from "esbuild";
import { cp, readFile, rm, writeFile } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await cp("public", "dist", { recursive: true });
const result = await build({
  entryPoints: ["src/client/app.tsx", "src/client/style.css"], outdir: "dist/assets", entryNames: "[name]-[hash]", bundle: true, minify: true,
  format: "esm", target: ["es2022", "safari16"], jsx: "automatic", jsxImportSource: "preact", external: ["/fonts/*"], metafile: true,
});
let page = await readFile("src/client/index.html", "utf8");
for (const [file, info] of Object.entries(result.metafile.outputs)) {
  page = page.replace(file.endsWith(".js") ? "{{js}}" : "{{css}}", file.slice("dist".length));
  console.log(file, `${Math.round(info.bytes / 1024)} KB`);
}
await writeFile("dist/index.html", page);
