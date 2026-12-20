import { resolve } from "node:path";
const out = process.argv[2];
if (!out) throw new Error("Pass a destination HTML path.");
const bundle = await Bun.build({ entrypoints:[resolve(import.meta.dir,"app.tsx")], target:"browser", format:"iife",
  minify:true, define:{"process.env.NODE_ENV":JSON.stringify("production")} });
if (!bundle.success || bundle.outputs.length !== 1) throw new Error(bundle.logs.join("\n"));
const script = (await bundle.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
const shell = await Bun.file(resolve(import.meta.dir,"index.html")).text();
await Bun.write(out, shell.replace("<!-- INLINE_APP -->", () => "<script>" + script + "</script>"));
