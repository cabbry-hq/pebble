// node --experimental-transform-types --import ./bench/node/register.mjs bench/run/cli.ts
import { register } from "node:module";

register("./loader.mjs", import.meta.url);
