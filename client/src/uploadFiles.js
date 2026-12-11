export const maxFileBytes = 2 * 1024 * 1024;

export function validateFile(file, kind) {
  const label = kind === "har" ? "HAR" : "OpenAPI";
  if (!file) throw new Error(`Choose an ${label} file.`);
  if (file.size > maxFileBytes) throw new Error(`The ${label} file must be 2 MB or smaller.`);
  const extension = /\.([^.]+)$/.exec(file.name ?? "")?.[1].toLowerCase();
  const allowed = kind === "har" ? ["har", "json"] : ["json", "yaml", "yml"];
  if (allowed.includes(extension)) return extension;
  const type = (file.type ?? "").toLowerCase();
  if (!extension) {
    if (type === "application/json") return "json";
    if (kind === "spec" && ["application/yaml", "text/yaml"].includes(type)) return "yaml";
  }
  throw new Error(`Choose ${kind === "har" ? "a .har or .json" : "a .json, .yaml or .yml"} file.`);
}

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
