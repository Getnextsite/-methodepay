// Outgoing webhooks go over node:https. Here hooks.example.com answers "ok"
// and every other host is refused, so nothing leaves the machine.
const https = require('node:https');
const { EventEmitter } = require('node:events');
https.request = (url, _options, onResponse) => {
  const req = new EventEmitter();
  req.end = () =>
    setImmediate(() => {
      if (url.hostname !== 'hooks.example.com') return req.emit('error', new Error(`The suite must not reach ${url.hostname}`));
      const res = Object.assign(new EventEmitter(), { statusCode: 200, destroy() {} });
      onResponse(res);
      res.emit('data', Buffer.from('ok'));
      res.emit('end');
    });
  return req;
};
