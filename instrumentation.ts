export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startDailySync } = await import("./instrumentation-node");
    await startDailySync();
  }
}
