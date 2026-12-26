export class LibraryError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

function exceedsSyncLimit(payload: string) {
  // Match /api/library's Content-Length check on the entire JSON request.
  // Each UTF-16 code unit contributes between one and three UTF-8 bytes.
  const limit = 8_000_000;
  if (payload.length > limit) return true;
  if (payload.length * 3 <= limit) return false;
  // Base64 artwork can fill most of the request. Avoid a second large
  // allocation when the JSON is entirely ASCII.
  if (!/[^\x00-\x7f]/.test(payload)) return false;
  return new TextEncoder().encode(payload).byteLength > limit;
}

function projectTooLarge() {
  return new LibraryError("Project too large for cloud storage.", 413);
}

export async function requestLibrary(body?: object, keepalive = false) {
  let payload = body && JSON.stringify(body);
  if (
    body &&
    "action" in body &&
    body.action === "push" &&
    payload &&
    exceedsSyncLimit(payload)
  ) {
    // An optional preview must never displace editable draft data.
    if (
      "draft" in body &&
      body.draft === true &&
      "item" in body &&
      body.item &&
      typeof body.item === "object" &&
      "thumb" in body.item &&
      body.item.thumb
    ) {
      payload = JSON.stringify({
        ...body,
        item: { ...body.item, thumb: undefined },
      });
      if (exceedsSyncLimit(payload)) throw projectTooLarge();
    } else throw projectTooLarge();
  }
  const r = await fetch(
    "/api/library",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive:
            keepalive && !!payload && new Blob([payload]).size < 64_000,
        }
      : { cache: "no-store" },
  );
  if (r.status === 413) throw projectTooLarge();
  const data = await r.json();
  if (!r.ok) throw new LibraryError(data.error, r.status);
  return data;
}
