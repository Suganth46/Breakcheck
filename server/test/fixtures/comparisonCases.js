const baseSpec = {
  openapi: '3.0.3',
  info: { title: 'BreakCheck comparison samples', version: '1.0.0' },
  paths: {
    '/status': { get: { responses: { 204: { description: 'Healthy' } } } },
    '/users': { post: {
      parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: {
          type: 'object', properties: { email: { type: 'string' } },
        } } },
      },
      responses: { 200: {
        description: 'Created user',
        content: { 'application/json': { schema: {
          type: 'object', required: ['id'],
          properties: { id: { type: 'string' }, displayName: { type: 'string' } },
        } } },
      } },
    } },
  },
};

function requestSchema(spec) {
  return spec.paths['/users'].post.requestBody.content['application/json'].schema;
}

function responseSchema(spec) {
  return spec.paths['/users'].post.responses[200].content['application/json'].schema;
}

function sample(name, change, expected, prepare = () => {}) {
  const from = structuredClone(baseSpec);
  prepare(from);
  const to = structuredClone(from);
  change(to);
  return { name, from, to, expected };
}

export const comparisonCases = [
  sample('removed endpoint', spec => { delete spec.paths['/status']; }, [
    { type: 'endpoint_removed', severity: 'breaking', field: null },
  ]),
  sample('added endpoint', spec => { spec.paths['/teams'] = structuredClone(spec.paths['/status']); }, [
    { type: 'endpoint_added', severity: 'safe', field: null },
  ]),
  sample('removed required response field', spec => {
    delete responseSchema(spec).properties.id;
    responseSchema(spec).required = [];
  }, [{ type: 'field_removed', severity: 'breaking', field: 'id' }]),
  { ...sample('removed optional response field', spec => {
    delete responseSchema(spec).properties.displayName;
  }, [{ type: 'field_removed', severity: 'breaking', field: 'displayName' }]),
  oasdiffBreaking: false,
  difference: 'BreakCheck flags all removed response fields; oasdiff allows removal of optional response fields.',
  },
  sample('added response field', spec => {
    responseSchema(spec).properties.nickname = { type: 'string' };
  }, [{ type: 'field_added', severity: 'safe', field: 'nickname' }]),
  sample('renamed response field', spec => {
    delete responseSchema(spec).properties.id;
    responseSchema(spec).properties.userId = { type: 'string' };
    responseSchema(spec).required = ['userId'];
  }, [
    { type: 'field_removed', severity: 'breaking', field: 'id' },
    { type: 'field_added', severity: 'safe', field: 'userId' },
  ]),
  sample('changed response field type', spec => {
    responseSchema(spec).properties.id.type = 'integer';
  }, [{ type: 'type_changed', severity: 'breaking', field: 'id' }]),
  sample('changed request field type', spec => {
    requestSchema(spec).properties.email.type = 'integer';
  }, [{ type: 'type_changed', severity: 'breaking', field: 'email' }]),
  sample('changed parameter type', spec => {
    spec.paths['/users'].post.parameters[0].schema.type = 'integer';
  }, [{ type: 'type_changed', severity: 'breaking', field: 'limit' }], spec => {
    spec.paths['/users'].post.parameters[0].schema.type = 'string';
  }),
  sample('unchanged field type with description edit', spec => {
    responseSchema(spec).properties.id.description = 'Stable user identifier';
  }, []),
  sample('new required request field', spec => {
    requestSchema(spec).properties.name = { type: 'string' };
    requestSchema(spec).required = ['name'];
  }, [{ type: 'field_added', severity: 'breaking', field: 'name' }]),
  sample('new optional request field', spec => {
    requestSchema(spec).properties.name = { type: 'string' };
  }, [{ type: 'field_added', severity: 'safe', field: 'name' }]),
  sample('new required parameter', spec => {
    spec.paths['/users'].post.parameters.push({ name: 'tenant', in: 'header', required: true, schema: { type: 'string' } });
  }, [{ type: 'parameter_added', severity: 'breaking', field: 'tenant' }]),
  sample('new optional parameter', spec => {
    spec.paths['/users'].post.parameters.push({ name: 'trace', in: 'header', schema: { type: 'string' } });
  }, [{ type: 'parameter_added', severity: 'safe', field: 'trace' }]),
  sample('optional request field made required', spec => {
    requestSchema(spec).required = ['email'];
  }, [{ type: 'input_required', severity: 'breaking', field: 'email' }]),
  sample('required request field made optional', spec => {
    requestSchema(spec).required = [];
  }, [{ type: 'input_optional', severity: 'safe', field: 'email' }], spec => {
    requestSchema(spec).required = ['email'];
  }),
  sample('optional parameter made required', spec => {
    spec.paths['/users'].post.parameters[0].required = true;
  }, [{ type: 'input_required', severity: 'breaking', field: 'limit' }]),
  sample('required parameter made optional', spec => {
    spec.paths['/users'].post.parameters[0].required = false;
  }, [{ type: 'input_optional', severity: 'safe', field: 'limit' }], spec => {
    spec.paths['/users'].post.parameters[0].required = true;
  }),
];

// BreakCheck's requested type-change rule also flags compatible widening.
comparisonCases.push({
  ...sample('request parameter integer widened to number', spec => {
    spec.paths['/users'].post.parameters[0].schema.type = 'number';
  }, [{ type: 'type_changed', severity: 'breaking', field: 'limit' }]),
  oasdiffBreaking: false,
  difference: 'BreakCheck flags every field type change; oasdiff accepts wider request types.',
});

// Checker IDs verified with oasdiff 1.41.0. Safe cases have no breaking checks.
export const expectedOasdiffChecks = new Map([
  ['removed endpoint', ['api-path-removed-without-deprecation']],
  ['removed required response field', ['response-required-property-removed']],
  ['renamed response field', ['response-required-property-removed']],
  ['changed response field type', ['response-property-type-changed']],
  ['changed request field type', ['request-property-type-changed']],
  ['changed parameter type', ['request-parameter-type-changed']],
  ['new required request field', ['new-required-request-property']],
  ['new required parameter', ['new-required-request-parameter']],
  ['optional request field made required', ['request-property-became-required']],
  ['optional parameter made required', ['request-parameter-became-required']],
]);
