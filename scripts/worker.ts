import { loadEnvironment } from "./environment";
loadEnvironment();
const { scheduleReminders, deliverReminders } = await import(
  "../src/server/reminders"
);
const { getSql } = await import("../src/db/connection");
let stopped = false;
let timer: ReturnType<typeof setTimeout> | undefined;
async function tick() {
  try {
    await scheduleReminders();
    await deliverReminders();
  } catch {
    console.error("[提醒任务] 执行失败，将在下一轮重试");
  }
  if (!stopped) timer = setTimeout(tick, 60000);
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    stopped = true;
    clearTimeout(timer);
    await getSql().end({ timeout: 20 });
    process.exit(0);
  });
await tick();
