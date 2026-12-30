import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const [wasm]=process.argv.slice(2);
vm.runInThisContext(readFileSync(new URL('./transport_check.js',import.meta.url),'utf8'));
console.log(JSON.stringify(await transportCheck(readFileSync(wasm))));
