// Monitor sintético de punta a punta de Snippet Searcher (Scripted API, runtime Node.js 22).
// Lo arma Terraform con templatefile: lo que va entre $${...} lo completa synthetics.tf.
//
// 1. Pide un access token a Auth0 con client credentials (la aplicación M2M de los monitores).
// 2. Crea un snippet válido por la API pública, igual que la UI.
// 3. Lo lee y comprueba que vuelve el mismo código.
// 4. Lo borra, aunque haya fallado la lectura, para no dejar snippets de prueba.
//
// Si un paso falla, el check falla con el paso y el status en el mensaje.
//
// Usa el fetch nativo de Node 22. El módulo request del runtime de New Relic es un adaptador sobre got que
// rechaza json: true junto con body ("The body, json and form options are mutually exclusive").
const assert = require('assert');

const BASE_URL = '${base_url}';
const CODE = 'let x: number = 5;\nprintln(x);';
// Que un servicio colgado no deje el check esperando para siempre.
const TIMEOUT_MS = 15000;

async function call(step, url, { method = 'GET', headers = {}, body } = {}, expected) {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  assert.strictEqual(response.status, expected, `$${step}: se esperaba $${expected} y respondió $${response.status} $${text}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const token = await call('Token de Auth0', 'https://${auth0_domain}/oauth/token', {
    method: 'POST',
    body: {
      grant_type: 'client_credentials',
      client_id: '${client_id}',
      client_secret: $secure.${secret_key},
      audience: '${auth0_audience}',
    },
  }, 200);
  const headers = { Authorization: `Bearer $${token.access_token}` };

  const created = await call('Crear el snippet', `$${BASE_URL}/api/snippets`, {
    method: 'POST',
    headers,
    body: {
      name: `synthetic-$${Date.now()}`,
      description: 'Creado por el monitor sintético de New Relic; se borra solo',
      language: 'printscript',
      version: '1.1',
      content: CODE,
    },
  }, 201);
  console.log(`Snippet creado: $${created.id}`);

  try {
    const read = await call('Leer el snippet', `$${BASE_URL}/api/snippets/$${created.id}`, { headers }, 200);
    assert.strictEqual(read.content, CODE, 'Leer el snippet: el código no es el que se guardó');
  } finally {
    await call('Borrar el snippet', `$${BASE_URL}/api/snippets/$${created.id}`, { method: 'DELETE', headers }, 204);
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  throw error; // Hace fallar el check.
}
