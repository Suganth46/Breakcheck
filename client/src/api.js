const apiBase = `${import.meta.env?.VITE_API_URL ?? ""}/api`;

export async function apiRequest(path, { token, body, ...options } = {}) {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach BreakCheck. Please try again.");
  }
  if (response.status === 401 && token) {
    window.dispatchEvent(
      new CustomEvent("breakcheck:unauthorized", { detail: token }),
    );
  }
  const data =
    response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
}
