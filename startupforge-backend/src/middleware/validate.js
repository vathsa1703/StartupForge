'use strict';

const { badRequest } = require('./errors');

/** Validate and replace req.body with the parsed value of a zod schema. */
const validateBody = (schema) => (req, res, next) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return next(badRequest('Please check the highlighted fields', parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))));
  }
  req.body = parsed.data;
  next();
};

module.exports = { validateBody };
