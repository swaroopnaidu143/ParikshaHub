import { readFile, writeFile } from 'node:fs/promises';

const spec = JSON.parse(await readFile('docs/openapi.json','utf8'));
const additions = {
  '/api/application/session': { get: 200 },
  '/api/allocation/cards/batches': { post: 202 },
  '/api/allocation/cards/batches/{id}': { get: 200 },
  '/api/allocation/cards/artifacts': { get: 200 },
  '/api/allocation/cards/compatibility': { get: 200 },
  '/api/examination/scans/batches/{id}': { post: 201, get: 200 },
  '/api/examination/scans/batches/{id}/chunk': { put: 200 },
  '/api/examination/scans/batches/{id}/complete': { post: 200 },
  '/api/examination/scoring-jobs': { post: 202 },
  '/api/examination/scoring-jobs/{id}': { get: 200 },
  '/api/results/merit/{revision}': { get: 200, delete: 200 },
  '/api/results/merit/{revision}/rebuild': { post: 200 },
  '/api/results/clock': { get: 200, put: 200 },
  '/api/notifications/review-alerts': { get: 200 },
  '/api/simulator/clock/advance': { post: 200 },
};
for (const service of ['application','allocation','examination','results','notifications']) {
  additions['/api/' + service + '/events/inbox'] = { get: 200 };
}
for (const [path, verbs] of Object.entries(additions)) {
  spec.paths[path] = {};
  for (const [verb, code] of Object.entries(verbs)) {
    const parameters = [...path.matchAll(/\{([^}]+)\}/g)].map(([,name]) => ({ in:'path', name, required:true, schema:{type:'string'} }));
    spec.paths[path][verb] = {
      ...(parameters.length ? {parameters} : {}),
      responses:{ [code]:{description:'Operation completed'}, default:{$ref:'#/components/responses/RequestError'} },
    };
  }
}
// JSON flow syntax is valid YAML 1.2 and retains the OpenAPI reference keys exactly.
await writeFile('docs/openapi.yaml', JSON.stringify(spec,null,2)+'\n');
