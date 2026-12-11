const { ZodError } = require('zod');

function errorHandler(error, _req, res, _next) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Request validation failed.', details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) },
    });
  }

  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  const code = error.code || 'INTERNAL_SERVER_ERROR';
  const message = statusCode >= 500 ? 'An unexpected error occurred.' : error.message;
  if (statusCode >= 500) console.error(error);
  return res.status(statusCode).json({ success: false, error: { code, message } });
}

module.exports = { errorHandler };
