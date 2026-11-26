'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { createAuth } = require('./middleware/auth');
const { createRouter } = require('./routes');
const { notFoundHandler, errorHandler } = require('./middleware/errors');

function createApp(env) {
  const app = express();
  app.set('trust proxy', 1); // behind Railway/Render/NGINX in production

  app.use(helmet());
  app.use(
    cors({
      // Only the configured frontends may call the API with cookies.
      origin: (origin, cb) => cb(null, !origin || env.clientOrigins.includes(origin)),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api', createRouter({ env, auth: createAuth(env) }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
