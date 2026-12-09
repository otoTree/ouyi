import { loadEnvironment } from "./environment";
loadEnvironment();
const { initialize } = await import("../src/server/initialize");
await initialize();
