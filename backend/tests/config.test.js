const { test } = require('node:test');
const assert = require('node:assert/strict');
const { jwtSecretProblem } = require('../src/config');

test('JWT secret is checked strictly in production only', () => {
  const strong = 'a'.repeat(20) + 'b7c9d1e3f5a7b9c1d3e5';
  assert.match(jwtSecretProblem('', 'development'), /not set/);
  assert.equal(jwtSecretProblem('dev', 'development'), null);
  assert.match(jwtSecretProblem('short', 'production'), /32 characters/);
  assert.match(jwtSecretProblem('your-super-secret-jwt-key-change-in-production', 'production'), /example/);
  assert.equal(jwtSecretProblem(strong, 'production'), null);
});
