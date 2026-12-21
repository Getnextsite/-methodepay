// Cookies and headers for suites that call server actions outside Next: one
// visitor, whose jar and address the suite can change.
const Module = require('node:module');
const visitor = { jar: new Map(), headers: new Headers() };
const stub = {
  cookies: () => ({
    get: (name) => (visitor.jar.has(name) ? { name, value: visitor.jar.get(name) } : undefined),
    set: (name, value) => void visitor.jar.set(name, value),
    delete: (name) => void visitor.jar.delete(name),
  }),
  headers: () => visitor.headers,
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'next/headers' ? stub : load.call(this, request, ...rest);
};
module.exports = { visitor };
