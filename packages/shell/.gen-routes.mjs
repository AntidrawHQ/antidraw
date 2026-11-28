import { Generator, getConfig } from "@tanstack/router-generator";
const root = process.cwd();
const config = getConfig({ routesDirectory: "./src/renderer/routes", generatedRouteTree: "./src/renderer/routeTree.gen.ts", target: "react" }, root);
await new Generator({ config, root }).run();
console.log("routes generated");
