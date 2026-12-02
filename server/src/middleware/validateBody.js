function invalid(message) {
  return Object.assign(new Error(message), { status: 400, expose: true });
}

export function validateBody({ properties, required = [] }) {
  return (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return next(invalid('Request body must be an object'));
    }

    for (const field of required) {
      if (!Object.hasOwn(body, field)) return next(invalid(`${field} is required`));
    }

    for (const [field, schema] of Object.entries(properties)) {
      if (body[field] === undefined) continue;
      const types = Array.isArray(schema) ? schema : [schema];
      const valid = types.some(type => {
        if (type === 'integer') return Number.isInteger(body[field]);
        if (type === 'array') return Array.isArray(body[field]);
        if (type === 'null') return body[field] === null;
        if (type === 'object') {
          return body[field] !== null && typeof body[field] === type && !Array.isArray(body[field]);
        }
        return typeof body[field] === type;
      });
      if (!valid) return next(invalid(`${field} must be ${types.join(' or ')}`));
    }

    return next();
  };
}
