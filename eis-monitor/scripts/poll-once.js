import { runPoll } from "../src/poller.js";

const seedOnly = process.argv.includes("--seed");
const result = await runPoll({ notify: !seedOnly, seedOnly });
console.log(JSON.stringify(result, null, 2));
