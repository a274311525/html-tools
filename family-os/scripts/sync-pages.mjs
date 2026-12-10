// Run from the family-os directory: node scripts/sync-pages.mjs
import {copyFileSync} from "node:fs";
const names=["app.js","index.html","manifest.webmanifest","sw.js","style.css","icon-192.png","icon-512.png"];
for(const name of names)copyFileSync(new URL("../client/"+name,import.meta.url),new URL("../"+name,import.meta.url));
console.log("GitHub Pages assets synchronized.");
