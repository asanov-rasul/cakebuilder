// Startup checks for environment settings.

// Anyone who knows the JWT signing secret can mint an admin token, so a
// missing, short or example secret is refused in production.
const WEAK_SECRETS = new Set(['change-me', 'changeme', 'secret', 'jwt_secret', 'your-secret-key', 'your_jwt_secret']);

// Returns null when the secret is acceptable, otherwise the reason.
function jwtSecretProblem(secret, env) {
  if (!secret) return 'JWT_SECRET is not set';
  if (env !== 'production') return null;
  if (secret.length < 32) return 'JWT_SECRET must be at least 32 characters in production';
  if (WEAK_SECRETS.has(secret.toLowerCase()) || /^your[-_ ]/i.test(secret)) {
    return 'JWT_SECRET is an example value; generate a new one';
  }
  return null;
}

module.exports = { jwtSecretProblem };
