import { resolve } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("Usage: bun demos/recurring-synthetic/build.ts /tmp/rasd-recurring-demo.html");

const build = await Bun.build({ entrypoints: [resolve(import.meta.dir, "app.ts")], target: "browser", format: "iife" });
if (!build.success || build.outputs.length !== 1) throw new Error(build.logs.join("\n"));
const script = (await build.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
const html = await Bun.file(resolve(import.meta.dir, "index.html")).text();
await Bun.write(out, html.replace("<!-- INLINE_APP -->", () => "<script>" + script + "</script>"));
