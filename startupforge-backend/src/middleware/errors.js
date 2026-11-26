'use strict';

class HttpError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

const notFound = (what = 'Not found') => new HttpError(404, what);
const badRequest = (message, details) => new HttpError(400, message, details);

/** Wrap async route handlers so rejections reach the error handler. */
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFoundHandler(req, res) {
  res.status(404).json({ success: false, message: `No route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message || 'Internal Server Error';
  if (err.code === '22P02') {
    // Postgres: malformed id (e.g. not a UUID) in the URL
    status = 404;
    message = 'Not found';
  } else if (err.code === '23505') {
    // Postgres: unique constraint (e.g. email already registered)
    status = 409;
    message = 'That already exists';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON body';
  }
  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err.cause || err);
    // Don't leak internals; AI failures get a message the UI can show.
    if (err.name !== 'AIError') message = 'Something went wrong on our side';
    else message = 'The AI did not respond properly. Please try again.';
  }
  res.status(status).json({ success: false, message, ...(err.details ? { details: err.details } : {}) });
}

module.exports = { HttpError, notFound, badRequest, wrap, notFoundHandler, errorHandler };
