import { auth } from "@clerk/nextjs/server";

export async function isAdmin() {
  const { userId } = await auth();
  const allowed = process.env.FILMSTRIP_ADMIN_ID?.trim();
  if (!allowed?.startsWith("user_")) return false;
  return userId === allowed;
}
