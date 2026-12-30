// Local offline export; the caller supplies separate retained catalog/source pins.
import {open,writeFile} from 'node:fs/promises';
import {assertNoDuplicateJsonKeys} from './sensorgraph-evidence.js';
import {prepareSpatialGraphCatalog} from './spatial-partitions.js';
const [input,output,catalog,source]=process.argv.slice(2);
if(!input||!output||!catalog||!source)throw Error('usage: spatial-graph-export.mjs INPUT OUTPUT CATALOG_SHA256 SOURCE_SHA256');
const f=await open(input,'r');let text;try{const b=Buffer.alloc(65537);let at=0;while(at<b.length){const {bytesRead}=await f.read(b,at,b.length-at,null);if(!bytesRead)break;at+=bytesRead;}if(at>65536)throw Error('manifest byte budget');text=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(0,at));}finally{await f.close();}
assertNoDuplicateJsonKeys(text);
const p=await prepareSpatialGraphCatalog(JSON.parse(text),catalog,source);
await writeFile(output,p.bytes,{flag:'wx',mode:0o600});console.log(JSON.stringify({catalog:p.catalog,source:p.source,regions:p.regions,productionAdmission:p.productionAdmission}));
