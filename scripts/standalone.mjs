// Puts the static files next to the standalone server that Next.js built, so that `npm start` and the container image run the same folder.
import { cpSync, existsSync, rmSync } from "node:fs";
const at = (p) => new URL(`../${p}`, import.meta.url);
for (const [from, to] of [[".next/static", ".next/standalone/.next/static"], ["public", ".next/standalone/public"]]) {
  if (!existsSync(at(from))) continue;
  rmSync(at(to), { recursive: true, force: true });
  cpSync(at(from), at(to), { recursive: true });
}
// The image holds this folder only. A file missing here would be found in the parent folder on a developer's computer, so look for it now.
const need = ["server.js", "node_modules/next/dist/compiled/next-server/app-page-turbo.runtime.prod.js", "node_modules/react/package.json"];
for (const f of need)
  if (!existsSync(at(`.next/standalone/${f}`))) {
    console.error(`the standalone folder lacks ${f}`);
    process.exit(1);
  }
