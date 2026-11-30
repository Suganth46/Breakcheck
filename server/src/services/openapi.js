export function validateOpenApi(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)
      || !Object.hasOwn(content, 'openapi')
      || typeof content.openapi !== 'string' || !content.openapi.trim()
      || !Object.hasOwn(content, 'paths')
      || !content.paths || typeof content.paths !== 'object' || Array.isArray(content.paths)) {
    throw Object.assign(new Error('Spec content must have an openapi string and a paths object'), {
      status: 400,
      expose: true,
    });
  }

  return content;
}
