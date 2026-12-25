export class LibraryError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function requestLibrary(body?: object) {
  const r = await fetch(
    "/api/library",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (r.status === 413)
    throw new LibraryError("Project too large for cloud storage.", 413);
  const data = await r.json();
  if (!r.ok) throw new LibraryError(data.error, r.status);
  return data;
}
