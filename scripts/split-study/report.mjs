// Offline only. Do not bundle this script or its output in the public worker.
import {historical,sha256} from "./historical.mjs";
import {journal} from "./journal.mjs";
import {readFileSync} from "node:fs";

const [mode,...args]=process.argv.slice(2);
let data;
if (mode==="replay" && args.length===3) {
  data=await historical(...args);
} else if (mode==="journal" && args.length>=3 && args.length<=4) {
  const [log,calendar,through,cutoff=new Date().toISOString()]=args;
  const raw=readFileSync(log,"utf8"),schedule=readFileSync(calendar,"utf8");
  data=journal(JSON.parse(raw),JSON.parse(schedule),through,cutoff);
  data.checks={sha256:{journal:sha256(raw),calendar:sha256(schedule)}};
} else {
  throw Error("Use replay KIT_ROOT RAW_PRICES_CSV SESSIONS_JSON or journal PRIVATE_LOG_JSON SESSIONS_JSON THROUGH_DAY [AS_OF_UTC]");
}
console.log(JSON.stringify(data,null,2));
