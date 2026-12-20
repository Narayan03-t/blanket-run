import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import app from '../src/app.js';

let server;
let baseUrl;

before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('Blanket Run API foundation', () => {
  it('GET /api/health returns 200 independently of MongoDB', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'blanket-run-api');
    assert.equal(typeof body.timestamp, 'string');
    assert.equal(typeof body.uptimeSeconds, 'number');
    assert.equal(typeof body.database, 'object');
    assert.equal(typeof body.database.configured, 'boolean');
    assert.equal(typeof body.database.status, 'string');
    assert.equal(typeof body.database.message, 'string');
    if (body.database.configured) {
      assert.ok(
        ['disconnected', 'connecting', 'connected', 'disconnecting', 'connection_failed'].includes(
          body.database.status
        )
      );
    } else {
      assert.equal(body.database.status, 'not_configured');
    }
    assert.equal(typeof body.routing, 'object');
    assert.equal(body.routing.provider, 'openrouteservice');
    assert.equal(typeof body.routing.configured, 'boolean');
  });

  it('unknown API route returns standardized 404 JSON', async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);

    const body = await response.json();
    assert.equal(body.error.code, 'NOT_FOUND');
  });

  it('malformed JSON returns standardized 400 JSON', async () => {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(response.status, 400);

    const body = await response.json();
    assert.equal(body.error.code, 'INVALID_JSON');
  });
});
