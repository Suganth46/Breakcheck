export function validateOpenApi(content) {
  if (content?.swagger !== undefined && (content.swagger !== '2.0' || content.openapi !== undefined)) {
    throw Object.assign(new Error('Use Swagger 2.0 or OpenAPI 3.0.x or 3.1.x.'), {
      status: 400, expose: true,
    });
  }

  if (!content || typeof content !== 'object' || Array.isArray(content)
      || (!content.swagger && (typeof content.openapi !== 'string' || !content.openapi.trim()))
      || !Object.hasOwn(content, 'paths')
      || !content.paths || typeof content.paths !== 'object' || Array.isArray(content.paths)) {
    throw Object.assign(new Error('Spec content must have an openapi string and a paths object'), {
      status: 400,
      expose: true,
    });
  }

  if (!content.swagger && !/^3\.(0|1)\.(0|[1-9]\d*)$/.test(content.openapi)) {
    throw Object.assign(new Error('Unsupported OpenAPI version. Use OpenAPI 3.0.x or 3.1.x.'), {
      status: 400, expose: true,
    });
  }

  return content;
}
