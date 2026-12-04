// node experiments/settle/shoot.mjs <out png prefix> <scene path from repo root> [body dir] [views as yaw:pitch,...]
import { createRequire } from "module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "child_process";
import { writeFileSync } from "fs";
const [prefix, scenePath, bodyDir, viewList = "0:8,40:10,90:5,180:8"] = process.argv.slice(2);
const server = spawn("python3", ["-m", "http.server", "8765", "--bind", "127.0.0.1"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 640, height: 860 } });
page.on("console", (m) => m.type() === "error" && console.log("page:", m.text()));
await page.goto(`http://127.0.0.1:8765/experiments/settle/render.html?dpr=${process.env.DPR ?? 1}`);
await page.waitForFunction(() => window.ready);
const n = await page.evaluate(([s, b]) => window.load("/" + s, b ? "/" + b : undefined), [scenePath, bodyDir === "-" ? undefined : bodyDir]);
for (const v of viewList.split(",")) {
  const [yaw, pitch] = v.split(":").map(Number);
  const url = await page.evaluate(([a, b]) => window.view(a, b), [yaw, pitch]);
  writeFileSync(`${prefix}-${yaw}.png`, Buffer.from(url.split(",")[1], "base64"));
}
console.log(`${n} stitches, ${viewList.split(",").length} views`);
await browser.close();
server.kill();
