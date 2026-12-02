const maxBytes = 2 * 1024 * 1024;

export async function prepareSpecUpload(version, file) {
  const trimmed = version.trim();
  if (!trimmed || trimmed.length > 100 || trimmed.includes("\u0000")) {
    throw new Error(
      "Version must contain 1 to 100 characters without null characters.",
    );
  }
  if (!file) throw new Error("Choose an OpenAPI JSON or YAML file.");
  if (file.size > maxBytes)
    throw new Error("The OpenAPI file must be 2 MB or smaller.");
  const fileType = (file.type ?? "").toLowerCase();
  const isYaml = fileType === "application/yaml" || fileType === "text/yaml"
    || (!fileType && /\.(?:yaml|yml)$/i.test(file.name ?? ""));
  const text = await file.text();
  let content;
  if (isYaml) {
    content = text;
  } else {
    try {
      content = JSON.parse(text);
    } catch {
      throw new Error("Could not read valid JSON from this file.");
    }
    if (
      !content ||
      typeof content !== "object" ||
      Array.isArray(content) ||
      typeof content.openapi !== "string" ||
      !content.openapi.trim() ||
      !content.paths ||
      typeof content.paths !== "object" ||
      Array.isArray(content.paths)
    ) {
      throw new Error(
        "The JSON must contain an openapi string and a paths object.",
      );
    }
  }
  const body = { version: trimmed, content };
  // Express limits the complete JSON request, including the version wrapper.
  if (new TextEncoder().encode(JSON.stringify(body)).length > maxBytes) {
    throw new Error("The upload request exceeds 2 MB. Reduce the spec size.");
  }
  return body;
}
