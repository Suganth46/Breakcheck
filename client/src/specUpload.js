import { parseDocument } from "yaml";
import { maxFileBytes, validateFile } from "./uploadFiles";

export async function validateSpecFile(file) {
  const format = validateFile(file, "spec");
  const isYaml = format === "yaml" || format === "yml";
  const text = await file.text();
  let document;
  try {
    if (isYaml) {
      const parsed = parseDocument(text);
      if (parsed.errors.length || parsed.warnings.length) throw new Error();
      document = parsed.toJS({ maxAliasCount: 20 });
      // Reject cycles and non-JSON values before the server parses the YAML again.
      const serialized = JSON.stringify(document, (key, value) => {
        if (typeof value === "number" && !Number.isFinite(value)) throw new Error();
        return value;
      });
      if (new TextEncoder().encode(serialized).length > maxFileBytes) {
        throw new Error("Parsed OpenAPI spec exceeds 2 MB.");
      }
    } else {
      document = JSON.parse(text);
    }
  } catch (error) {
    if (error.message === "Parsed OpenAPI spec exceeds 2 MB.") throw error;
    throw new Error(`Could not read valid ${isYaml ? "YAML" : "JSON"} from this file.`);
  }
  if (
    !document || typeof document !== "object" || Array.isArray(document)
    || (document.swagger !== "2.0" && (typeof document.openapi !== "string" || !document.openapi.trim()))
    || !document.paths || typeof document.paths !== "object" || Array.isArray(document.paths)
  ) {
    throw new Error(`The ${isYaml ? "YAML" : "JSON"} must contain an openapi string and a paths object.`);
  }
  return isYaml ? text : document;
}

export async function prepareSpecUpload(version, file) {
  const trimmed = version.trim();
  if (!trimmed || trimmed.length > 100 || trimmed.includes("\u0000")) {
    throw new Error("Version must contain 1 to 100 characters without null characters.");
  }
  if (!file) throw new Error("Choose an OpenAPI JSON or YAML file.");
  const content = await validateSpecFile(file);
  const body = { version: trimmed, content };
  // Express limits the complete JSON request, including the version wrapper.
  if (new TextEncoder().encode(JSON.stringify(body)).length > maxFileBytes) {
    throw new Error("The upload request exceeds 2 MB. Reduce the spec size.");
  }
  return body;
}
