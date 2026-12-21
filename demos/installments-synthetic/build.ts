import { resolve } from "node:path";
const out = process.argv[2];
if (!out) throw new Error("Pass a destination HTML path.");
const bundle = await Bun.build({ entrypoints:[resolve(import.meta.dir,"app.tsx")], target:"browser", format:"iife",
  minify:true, define:{"process.env.NODE_ENV":JSON.stringify("production")} });
if (!bundle.success) throw new Error(bundle.logs.join("\n"));
const js = bundle.outputs.find(output => output.path.endsWith(".js"));
const css = bundle.outputs.find(output => output.path.endsWith(".css"));
if (!js || !css) throw new Error("Missing app assets");
const script = (await js.text()).replace(/<\/script/gi, "<\\/script");
const shell = await Bun.file(resolve(import.meta.dir,"index.html")).text();
const cssText = await css.text();
await Bun.write(out, shell.replace("<!-- INLINE_APP -->", () => "<style>" + cssText + "</style><script>" + script + "</script>"));
