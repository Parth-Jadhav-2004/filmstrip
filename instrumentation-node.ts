// Long-running local Next.js servers only. Amplify's cloud schedule runs independently.
export async function startDailySync() {
  if (
    process.env.AMPLIFY_BACKEND_BRANCH_ARN ||
    process.env.AMPLIFY_BACKEND_URL ||
    process.env.DIARY_SYNC_SECRET ||
    process.env.NEXT_PHASE === "phase-production-build"
  )
    return;
  const { syncBatch, day } = await import("./app/api/diary/archive");
  async function run() {
    try {
      let cursor: string | null | undefined = "";
      let failed = 0;
      do {
        const result = await syncBatch(cursor);
        failed += result.failed;
        cursor = result.next;
      } while (cursor);
      if (failed)
        console.warn("Daily diary sync could not refresh %d feeds.", failed);
    } catch {
      console.error("Daily diary sync failed to access storage.");
    } finally {
      setTimeout(run, day - (Date.now() % day)).unref();
    }
  }
  setTimeout(run, 1000).unref();
}
