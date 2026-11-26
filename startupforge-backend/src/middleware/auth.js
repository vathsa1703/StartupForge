'use strict';

const jwt = require('jsonwebtoken');
const repo = require('../db/repo');
const { isUuid } = require('../db');
const { HttpError } = require('./errors');

const COOKIE = 'sf_token';
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function createAuth(env) {
  const cookieOptions = {
    httpOnly: true,
    secure: env.isProd,
    // Frontend and API on different sites in production need SameSite=None.
    sameSite: env.isProd ? 'none' : 'lax',
    maxAge: MAX_AGE_MS,
    path: '/',
  };

  const issue = (res, user) => {
    const token = jwt.sign({ sub: user.id }, env.JWT_SECRET, { expiresIn: '7d' });
    res.cookie(COOKIE, token, cookieOptions);
    return token;
  };

  const clear = (res) => res.clearCookie(COOKIE, { ...cookieOptions, maxAge: undefined });

  const requireAuth = async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      const token = req.cookies?.[COOKIE] || (header.startsWith('Bearer ') ? header.slice(7) : null);
      if (!token) throw new HttpError(401, 'Please sign in');
      let payload;
      try {
        payload = jwt.verify(token, env.JWT_SECRET);
      } catch {
        throw new HttpError(401, 'Your session has expired. Please sign in again.');
      }
      const user = isUuid(payload.sub) ? await repo.users.byId(payload.sub) : null;
      if (!user) throw new HttpError(401, 'Please sign in');
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };

  return { issue, clear, requireAuth };
}

module.exports = { createAuth };
