import { isAdmin } from "./access";
import { report } from "./report";
export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!(await isAdmin())) return new Response(null, { status: 404, headers });
  try {
    return Response.json(
      await report(new URL(req.url).searchParams.get("live") === "1"),
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Metrics unavailable" },
      { status: 503, headers },
    );
  }
}
