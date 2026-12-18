// `server-only` is a guard Next.js resolves at build time. Outside Next (this
// suite runs the server code directly with tsx) it has nothing to guard.
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'server-only') return __filename;
  return resolve.call(this, request, ...rest);
};
