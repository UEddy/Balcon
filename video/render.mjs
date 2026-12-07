// Renders every loop to out/: an H.264 MP4 and a PNG poster of the finished state.
// Pass a browser with BROWSER=/path/to/chrome-headless-shell, or let Remotion download its own.
import { execFileSync } from "node:child_process";

const ids = ["checkin", "claim", "hero-checkin", "hero-claim"].flatMap((n) => [`${n}-light`, `${n}-dark`]);
const browser = process.env.BROWSER ? [`--browser-executable=${process.env.BROWSER}`] : [];
const run = (args) => execFileSync("npx", ["remotion", ...args, ...browser], { stdio: "inherit" });

for (const id of ids) {
  run(["render", "src/index.ts", id, `out/${id}.mp4`, "--codec=h264", "--crf=22", "--muted"]);
  run(["still", "src/index.ts", id, `out/${id}.png`, "--frame=180"]);
}
