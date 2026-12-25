import { notFound } from "next/navigation";
import { isAdmin } from "../api/admin/access";
import Dashboard from "./Dashboard";

export const metadata = {
  title: "Admin · Filmstrip",
  robots: { index: false, follow: false },
};
export default async function AdminPage() {
  if (!(await isAdmin())) notFound();
  return <Dashboard />;
}
